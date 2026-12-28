// Operator selects the tenant, document and download. No stored browser profile.
const { createInterface } = require("node:readline/promises");
const { mkdir, lstat, open } = require("node:fs/promises");
const { resolve, join } = require("node:path");
const { createHash } = require("node:crypto");

function portalOrigin(portal, address) {
  if (portal === "lexware") return "https://app.lexware.de";
  if (portal !== "addison") throw Error("Portal lexware oder addison wählen.");
  const url = new URL(address);
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.href !== url.origin + "/" ||
    !url.hostname.includes(".")
  )
    throw Error(
      "Nur die bekannte HTTPS-Portaladresse der Kanzlei ohne Pfad angeben.",
    );
  return url.origin;
}

function checkFile(portal, name, bytes) {
  if (!bytes.length || bytes.length > 16 * 1024 * 1024)
    throw Error("Dateigröße prüfen.");
  if (
    portal === "addison" &&
    /\.pdf$/i.test(name) &&
    bytes.subarray(0, 5).toString() === "%PDF-" &&
    bytes.subarray(-1024).includes("%%EOF")
  )
    return "pdf";
  if (portal === "lexware") {
    if (/\.zip$/i.test(name) && bytes.readUInt32BE(0) === 0x504b0304)
      return "zip";
    const header = bytes
      .subarray(0, 4096)
      .toString()
      .replace(/^(?:\uFEFF)?(?:sep=.\r?\n)?/i, "")
      .split(/\r?\n/)[0];
    if (
      /\.csv$/i.test(name) &&
      /[;,]/.test(header) &&
      /nummer|nr\b/i.test(header) &&
      /betrag|brutto|summe/i.test(header) &&
      /datum/i.test(header) &&
      !/[<>\0]/.test(header)
    )
      return "csv";
  }
  throw Error("Unerwartetes Dateiformat. Download verworfen.");
}

async function capture(page, origin, portal, dir) {
  const match = () => new URL(page.url()).origin === origin;
  if (!match()) throw Error("Zur geprüften Portaladresse zurückkehren.");
  let changed = false;
  const guard = (frame) => {
    if (frame === page.mainFrame() && !match()) changed = true;
  };
  page.on("framenavigated", guard);
  try {
    const download = await page.waitForEvent("download", { timeout: 90000 });
    const url = new URL(download.url());
    if (
      changed ||
      !match() ||
      url.origin !== origin ||
      !["https:", "blob:"].includes(url.protocol)
    )
      throw Error("Download von abweichender Adresse verworfen.");
    const stream = await download.createReadStream();
    const chunks = [];
    let size = 0;
    for await (const chunk of stream) {
      size += chunk.length;
      if (size > 16 * 1024 * 1024) throw Error("Datei zu groß.");
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    const ext = checkFile(portal, download.suggestedFilename(), bytes);
    const hash = createHash("sha256").update(bytes).digest("hex");
    const file = await open(
      join(dir, portal + "-" + hash + "." + ext),
      "wx",
      0o600,
    );
    try {
      await file.writeFile(bytes);
    } finally {
      await file.close();
    }
    return ext;
  } finally {
    page.off("framenavigated", guard);
  }
}

async function main() {
  const [portal, directory, address] = process.argv.slice(2);
  if (!directory) throw Error("Privaten Zielordner angeben.");
  const origin = portalOrigin(portal, address);
  const dir = resolve(directory);
  process.umask(0o077);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const info = await lstat(dir);
  if (!info.isDirectory() || info.mode & 0o077 || info.uid !== process.getuid())
    throw Error(
      "Eigenen, privaten Ordner ohne Gruppen- oder Fremdrechte verwenden.",
    );
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  let browser;
  try {
    if (
      (await prompt.question(
        "Adresse mit dem Kanzleischreiben bzw. Lexware vergleichen · " +
          origin +
          " · mit JA öffnen: ",
      )) !== "JA"
    )
      return;
    browser = await require("playwright-core").chromium.launch({
      channel: "chrome",
      headless: false,
    });
    const page = await browser.newPage({ acceptDownloads: true });
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    while (
      (await prompt.question(
        "Anmelden, Mandant und Dokument prüfen. Enter vor dem Download, q beendet. ",
      )) === ""
    ) {
      console.log("Jetzt eine Datei im selben Tab herunterladen.");
      try {
        console.log(
          (await capture(page, origin, portal, dir)).toUpperCase() +
            " gespeichert. Vor Übernahme in Cashloop prüfen.",
        );
      } catch (err) {
        if (err.code === "EEXIST") {
          console.log("Bereits gespeichert.");
          continue;
        }
        throw err;
      }
    }
  } finally {
    prompt.close();
    await browser?.close();
  }
}
if (require.main === module)
  main().catch(() => {
    console.error(
      "Abgebrochen. Prüfe Portaladresse, Dateiformat, privaten Zielordner und Anmeldung.",
    );
    process.exitCode = 1;
  });
module.exports = { portalOrigin, checkFile, capture };
