/**
 * With Playwright installed and the site served locally, run
 * CHROME_PATH=/path/to/chrome node tools/test_tour.cjs http://127.0.0.1:8000/
 */
const assert = require("node:assert/strict");
const {chromium} = require("playwright");
const url = new URL(process.argv[2] || "http://127.0.0.1:8000/");

async function exercise(browser, reduced) {
  const page = await browser.newPage({
    viewport: reduced ? {width: 390, height: 844} : {width: 1366, height: 864},
    reducedMotion: reduced ? "reduce" : "no-preference",
  });
  const errors = [], sheets = [], blocked = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("response", response => {
    if (response.status() >= 400) errors.push(response.url());
  });
  page.on("request", request => {
    if (request.url().includes("/teardown/")) sheets.push(new URL(request.url()).pathname.split("/").pop());
  });
  // Missing frames in the middle of a turn used to halt the scroll clock.
  await page.route(/\/product\/motion\/(043|044|058)\.webp/, route => {
    blocked.push(route.request().url());
    return route.abort();
  });
  if (reduced) {
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, ...args) {
        return type.startsWith("webgl") ? null : getContext.call(this, type, ...args);
      };
    });
  }
  await page.goto(url.href + "#sequence");
  const ready = renderer => page.waitForFunction(expected =>
    document.querySelector("#room-stage").dataset.renderer === expected, renderer);
  const seek = n => page.locator("#sequence-scrub").evaluate((slider, value) => {
    slider.value = value;
    slider.dispatchEvent(new Event("input", {bubbles: true}));
  }, n);
  await ready(reduced ? "poster" : "webgl");
  await page.locator("[data-room-lamp]").click();
  await page.waitForFunction(() => window.NultraRoom.getState().lit === 1);
  // Start fetching the extraction while reading about the battery. These
  // sheets are beyond the current decoder queue and optional in reduced motion.
  const extraction = reduced ? null : page.waitForRequest(/\/teardown\/027-1\.webp/);
  await seek(39);
  await page.waitForSelector(".wall-battery-pin:not([hidden])", {state: "attached"});
  if (reduced) assert(!sheets.includes("027-1.webp"));
  else await extraction;
  await seek(46);
  await page.waitForFunction(() => performance.getEntriesByType("resource")
    .some(entry => entry.name.includes("fasteners.webp")));
  assert(!sheets.some(name => /^(00[789]|01\d|02[0-6])\.webp$/.test(name)), "Downloaded redundant screw poses");
  await seek(68);
  await page.waitForFunction(() => !document.querySelector(".teardown-photographs").hidden &&
    window.NultraRoom.getState().displayedProgress > .67);
  await seek(81);
  await page.waitForSelector('#sequence[data-inspection="board"]');
  if (reduced) {
    await seek(100);
  } else {
    await page.evaluate(() => {
      const section = document.querySelector("#sequence"), pin = section.querySelector(".sequence-pin");
      const end = section.getBoundingClientRect().bottom + scrollY - pin.offsetHeight - parseFloat(getComputedStyle(pin).top);
      scrollTo({top: Math.ceil(end), behavior: "instant"});
    });
  }
  await page.waitForFunction(() => document.querySelector("#sequence-scrub").value === "100" &&
    document.querySelector("#sequence").dataset.inspection === "relay", null, {timeout: 8000});
  assert(blocked.length > 0, "Missing frame test did not run");
  await page.locator('[data-chapter-at="0"]').click();
  await page.waitForFunction(() => window.NultraRoom.getState().displayedProgress === 0);
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  await page.close();
  console.log(reduced ? "Portrait, reduced motion and poster fallback passed" : "Desktop WebGL and fast scrolling passed");
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    chromiumSandbox: true,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  try {
    await exercise(browser, false);
    await exercise(browser, true);
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
