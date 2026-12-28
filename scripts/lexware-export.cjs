const { chromium } = require("playwright-core");
const { readFile, mkdir, stat, writeFile } = require("node:fs/promises");
const { resolve } = require("node:path");
const { createInterface } = require("node:readline/promises");

const origin = "https://app.lexware.de";
const dateInput = /^(?:\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2})$/;

async function exportInvoices(page, options, allowedOrigin = origin) {
  function checkOrigin() {
    if (new URL(page.url()).origin !== allowedOrigin) {
      throw Error("Der Browser muss im angemeldeten Lexware-Konto stehen.");
    }
  }
  async function step(label, action) {
    checkOrigin();
    try {
      await action();
    } catch {
      throw Error(
        "Schritt nicht bestätigt · " +
          label +
          ". Prüfe Anmeldung, Ansicht und sichtbare Beschriftung.",
      );
    }
  }
  for (const [label, role] of [
    [options.settings, "button"],
    [options.export, "link"],
    [options.more, "tab"],
  ]) {
    if (label)
      await step(label, () =>
        page
          .getByRole(role, { name: label, exact: true })
          .click({ timeout: 8000 }),
      );
  }
  const panel = page.getByRole("region", { name: options.panel, exact: true });
  await step(options.panel, () =>
    panel.waitFor({ state: "visible", timeout: 8000 }),
  );
  for (const [label, value] of [
    [options.fromLabel, options.from],
    [options.toLabel, options.to],
  ]) {
    if (!dateInput.test(value))
      throw Error("Zeitraum in der Konfiguration prüfen.");
    await step(label, () =>
      panel.getByLabel(label, { exact: true }).fill(value, { timeout: 8000 }),
    );
  }
  checkOrigin();
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    panel
      .getByRole("button", { name: options.download, exact: true })
      .click({ timeout: 8000 }),
  ]);
  if (!download.suggestedFilename().toLowerCase().endsWith(".csv"))
    throw Error("Es wurde keine CSV angeboten.");
  const path = await download.path();
  const { size } = await stat(path);
  if (!size || size > 5_000_000)
    throw Error("Export ist leer oder größer als 5 MB.");
  const bytes = await readFile(path);
  let csv;
  try {
    csv = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    csv = new TextDecoder("windows-1252").decode(bytes);
  }
  const header = csv
    .replace(/^\uFEFF/, "")
    .replace(/^sep=.\r?\n/i, "")
    .split(/\r?\n/, 1)[0]
    .toLowerCase();
  if (
    !/[;,]/.test(header) ||
    !/(nummer|nr\b)/.test(header) ||
    !/(betrag|brutto|summe)/.test(header) ||
    !/datum/.test(header)
  ) {
    throw Error("Der Download enthält keine erkennbare Rechnungsliste.");
  }
  return bytes;
}

async function main() {
  const [settings, directory] = process.argv.slice(2);
  if (!settings || !directory)
    throw Error(
      "Aufruf: node scripts/lexware-export.cjs CONFIG.json AUSGABEVERZEICHNIS",
    );
  const options = JSON.parse(await readFile(settings, "utf8"));
  for (const key of [
    "panel",
    "download",
    "fromLabel",
    "toLabel",
    "from",
    "to",
  ]) {
    if (typeof options[key] !== "string" || !options[key].trim())
      throw Error("Konfiguration prüfen · " + key);
  }
  process.umask(0o077);
  const browser = await chromium.launch({ channel: "chrome", headless: false });
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const page = await browser.newPage({ acceptDownloads: true });
    await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
    await prompt.question(
      "In Lexware anmelden und ggf. 2FA bestätigen. Dann hier Enter drücken. ",
    );
    const csv = await exportInvoices(page, options);
    const folder = resolve(directory);
    await mkdir(folder, { mode: 0o700, recursive: true });
    const stamp = new Date().toISOString().replaceAll(":", "-");
    await writeFile(resolve(folder, "lexware-" + stamp + ".csv"), csv, {
      mode: 0o600,
      flag: "wx",
    });
    console.log(
      "CSV gespeichert. Öffne in Cashloop den Rechnungsabgleich für die Vorschau.",
    );
  } finally {
    prompt.close();
    await browser.close();
  }
}

if (require.main === module)
  main().catch((error) => {
    console.error(error.message.split("\n")[0]);
    process.exitCode = 1;
  });
module.exports = { exportInvoices };
