const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const STORE_SLUG = process.env.SHOPIFY_STORE_SLUG || "63921b-2";
const APP_URL = `https://admin.shopify.com/store/${STORE_SLUG}/apps/digital-downloads`;
const OUTPUT_FILE = path.join(__dirname, "download_links.csv");
const COOKIES_FILE = path.join(__dirname, "cookies.json");

if (!fs.existsSync(COOKIES_FILE)) {
  console.error("Missing cookies.json — see README for setup instructions.");
  process.exit(1);
}
const COOKIES = JSON.parse(fs.readFileSync(COOKIES_FILE, "utf-8"));

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  console.log("Starting Shopify Digital Downloads Scraper...\n");

  const browser = await chromium.launch({ headless: false, slowMo: 100 });
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await context.addCookies(COOKIES);
  const page = await context.newPage();

  // Go to product list
  console.log("Navigating to Digital Downloads...");
  await page.goto(APP_URL, { waitUntil: "domcontentloaded", timeout: 120000 });
  await delay(8000);

  const appFrame = await getAppFrame(page);

  // Step 1: Get all products with pagination
  console.log("Scraping products...");
  const products = await scrapeAllProducts(appFrame);
  console.log(`Found ${products.length} products\n`);

  // Step 2: For each product, get variants and create download links
  // Support resuming from existing data
  const existingJson = path.join(__dirname, "download_links.json");
  let allLinks = [];
  const processedProducts = new Set();
  if (fs.existsSync(existingJson)) {
    allLinks = JSON.parse(fs.readFileSync(existingJson, "utf-8"));
    allLinks.forEach((l) => processedProducts.add(l.product));
    console.log(`Loaded ${allLinks.length} existing links (${processedProducts.size} products already done)\n`);
  }

  for (let i = 0; i < products.length; i++) {
    const p = products[i];

    if (processedProducts.has(p.name)) {
      console.log(`[${i + 1}/${products.length}] ${p.name} — skipped (already done)`);
      continue;
    }

    console.log(`[${i + 1}/${products.length}] ${p.name}`);

    try {
      const productUrl = `${APP_URL}/products/${p.id}`;
      await page.goto(productUrl, { waitUntil: "domcontentloaded", timeout: 120000 });
      await delay(6000);

      const pFrame = await getAppFrame(page);

      const variants = await pFrame.evaluate(() => {
        const modal = document.querySelector("#generate-url-variant-picker-modal");
        if (!modal) return [];

        const clickables = modal.querySelectorAll("s-clickable");
        return Array.from(clickables).map((c, idx) => {
          const textEl = c.querySelector("s-text");
          return {
            name: textEl ? textEl.textContent.trim() : c.textContent.trim(),
            index: idx,
          };
        }).filter((v) => v.name);
      });

      console.log(`  ${variants.length} variants: ${variants.map((v) => v.name).join(", ")}`);

      for (const variant of variants) {
        try {
          const link = await createLinkForVariant(pFrame, page, variant);
          if (link) {
            allLinks.push({ product: p.name, variant: variant.name, downloadLink: link });
            console.log(`    ${variant.name} -> ${link}`);
          } else {
            console.log(`    ${variant.name} -> (no link captured)`);
          }
        } catch (err) {
          console.error(`    ${variant.name} -> ERROR: ${err.message}`);
          await pFrame.evaluate(() => {
            const m = document.querySelector("s-modal[open]");
            if (m) m.removeAttribute("open");
          }).catch(() => {});
        }
        await delay(2000);
      }

      saveResults(allLinks);
    } catch (err) {
      console.error(`  Error: ${err.message}`);
    }
    await delay(1000);
  }

  console.log(`\nDone! ${allLinks.length} total links saved.`);
  console.log(`  CSV: ${OUTPUT_FILE}`);
  console.log(`  JSON: ${path.join(__dirname, "download_links.json")}`);
  await browser.close();
}

async function getAppFrame(page) {
  for (let i = 0; i < 15; i++) {
    for (const frame of page.frames()) {
      if (frame.url().includes("delivery.shopifyapps.com")) return frame;
    }
    await delay(2000);
  }
  throw new Error("Could not find delivery.shopifyapps.com iframe");
}

async function scrapeAllProducts(appFrame) {
  const allProducts = [];
  let pageNum = 1;

  while (true) {
    await delay(2000);
    const products = await appFrame.evaluate(() => {
      return Array.from(document.querySelectorAll("s-table-row")).map((row) => {
        const clickDelegate = row.getAttribute("clickdelegate") || "";
        const idMatch = clickDelegate.match(/product-link-(\d+)/);
        const titleLink = row.querySelector('[data-testid="product-title"]');
        return {
          id: idMatch ? idMatch[1] : "",
          name: titleLink ? titleLink.textContent.trim() : "",
        };
      }).filter((p) => p.id && p.name);
    });

    console.log(`  Page ${pageNum}: ${products.length} products`);
    allProducts.push(...products);

    const hasNext = await appFrame.evaluate(() => {
      const table = document.querySelector("s-table[paginate]");
      return table && table.hasAttribute("hasnextpage") && table.getAttribute("hasnextpage") !== "false";
    });

    if (hasNext) {
      const clicked = await appFrame.evaluate(() => {
        const table = document.querySelector("s-table[paginate]");
        if (!table || !table.shadowRoot) return false;
        const nextBtn = table.shadowRoot.querySelector("button[aria-label*='next' i], button:last-of-type");
        if (nextBtn && !nextBtn.disabled) {
          nextBtn.click();
          return true;
        }
        table.dispatchEvent(new CustomEvent("next-page"));
        return true;
      });

      if (clicked) {
        await delay(4000);
        pageNum++;
      } else {
        break;
      }
    } else {
      break;
    }
  }

  return allProducts;
}

async function createLinkForVariant(frame, page, variant) {
  let modalOpened = false;

  try {
    const adminBtn = await page.$("button:has-text('Create download link')");
    if (adminBtn) {
      await adminBtn.click();
      await delay(2000);
      modalOpened = true;
    }
  } catch (e) {}

  if (!modalOpened) {
    await frame.evaluate(() => {
      const modal = document.querySelector("#generate-url-variant-picker-modal");
      if (modal) {
        modal.setAttribute("open", "");
        if (typeof modal.show === "function") modal.show();
      }
    });
    await delay(2000);
  }

  const isModalOpen = await frame.evaluate(() => {
    const modal = document.querySelector("#generate-url-variant-picker-modal");
    return modal && (modal.hasAttribute("open") || modal.getAttribute("open") !== null);
  });

  if (!isModalOpen) {
    await page.evaluate(() => {
      const iframe = document.querySelector("iframe[src*='delivery.shopifyapps.com']");
      if (iframe) {
        iframe.contentWindow.postMessage(
          JSON.stringify({ type: "dispatch", payload: { type: "APP::TITLE_BAR::BUTTONS::BUTTON::CLICK", payload: { label: "Create download link" } } }),
          "*"
        );
      }
    });
    await delay(2000);
  }

  await frame.evaluate((variantName) => {
    const modal = document.querySelector("#generate-url-variant-picker-modal");
    if (!modal) return;

    const clickables = modal.querySelectorAll("s-clickable");
    for (const c of clickables) {
      const textEl = c.querySelector("s-text");
      const text = textEl ? textEl.textContent.trim() : c.textContent.trim();
      if (text === variantName) {
        c.click();
        c.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        break;
      }
    }
  }, variant.name);
  await delay(1000);

  await frame.evaluate(() => {
    const modal = document.querySelector("#generate-url-variant-picker-modal");
    if (!modal) return;
    const createBtn = modal.querySelector('s-button[variant="primary"]');
    if (createBtn) {
      createBtn.removeAttribute("disabled");
      createBtn.click();
    }
  });
  await delay(5000);

  const link = await frame.evaluate(() => {
    const modals = document.querySelectorAll("s-modal");
    for (const modal of modals) {
      const text = modal.textContent;
      const match = text.match(/https:\/\/delivery\.shopifyapps\.com\/[^\s"'<>)]+/);
      if (match) return match[0];
    }
    for (const input of document.querySelectorAll("input, s-text-field")) {
      const val = input.value || input.getAttribute("value") || "";
      if (val.includes("delivery.shopifyapps.com")) return val;
    }
    const match = document.body.innerText.match(/https:\/\/delivery\.shopifyapps\.com\/[^\s"'<>)]+/);
    return match ? match[0] : null;
  });

  await frame.evaluate(() => {
    document.querySelectorAll("s-modal[open], s-modal").forEach((m) => {
      m.removeAttribute("open");
    });
  });
  await delay(500);

  return link;
}

function saveResults(links) {
  const header = "Product,Variant,Download Link\n";
  const rows = links.map(
    (l) => `"${l.product.replace(/"/g, '""')}","${l.variant.replace(/"/g, '""')}","${l.downloadLink}"`
  );
  fs.writeFileSync(OUTPUT_FILE, header + rows.join("\n"));
  fs.writeFileSync(path.join(__dirname, "download_links.json"), JSON.stringify(links, null, 2));
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
