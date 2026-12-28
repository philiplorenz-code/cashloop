// Follow the rendered navigation, including links inside a section disclosure.
module.exports = async function clickAction(page, action) {
  const selector = '[data-go="' + action + '"]';
  const visible = page.locator(selector + ":visible").first();
  if (!(await visible.count()) && action.indexOf(":") === -1) {
    const headerLink = page.locator(".header-menu " + selector);
    if (await headerLink.count())
      await page.locator(".header-menu > summary").click();
    const area = await page.evaluate((id) => navArea(id)?.key, action);
    const menuLink = page.locator(".area-more " + selector);
    if (area && !(await visible.count()) && !(await menuLink.count())) {
      const areaLink = page.locator(".app-header [data-go='" + area + "']").first();
      if (!(await areaLink.isVisible()))
        await page.locator(".header-menu > summary").click();
      await areaLink.click();
    }
    if (!(await visible.count()) && (await menuLink.count()))
      await page.locator(".area-more > summary").click();
  }
  await visible.click();
};
