# Shopify Digital Downloads Scraper

Automated scraper that generates download links for all product variants in the Shopify Digital Downloads app using Playwright browser automation.

## Features

- Scrapes all products from the Digital Downloads app (with pagination support)
- Generates download links for every variant (Ableton Live, FL Studio, Logic Pro X, etc.)
- Handles Shopify's custom web components (`s-table`, `s-modal`, `s-clickable`) and shadow DOM
- Supports resuming from where it left off if interrupted
- Saves results to both CSV and JSON formats

## Prerequisites

- Node.js (v18+)
- A Shopify store with the Digital Downloads app installed

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Create a `cookies.json` file with your Shopify session cookies:
   ```json
   [
     { "name": "koa.sid", "value": "YOUR_VALUE", "domain": "admin.shopify.com", "path": "/", "httpOnly": true, "secure": true, "sameSite": "None" },
     { "name": "koa.sid.sig", "value": "YOUR_VALUE", "domain": "admin.shopify.com", "path": "/", "httpOnly": true, "secure": true, "sameSite": "None" },
     { "name": "_shopify_essential_", "value": "YOUR_VALUE", "domain": ".shopify.com", "path": "/", "secure": true, "sameSite": "Lax" },
     { "name": "_shopify_s", "value": "YOUR_VALUE", "domain": ".shopify.com", "path": "/", "secure": true, "sameSite": "Lax" },
     { "name": "_shopify_y", "value": "YOUR_VALUE", "domain": ".shopify.com", "path": "/", "secure": true, "sameSite": "Lax" },
     { "name": "_merchant_essential", "value": "YOUR_VALUE", "domain": ".shopify.com", "path": "/", "httpOnly": true, "secure": true, "sameSite": "Lax" },
     { "name": "_merchant_marketing", "value": "YOUR_VALUE", "domain": ".shopify.com", "path": "/", "httpOnly": true, "secure": true, "sameSite": "Lax" }
   ]
   ```

   To get these cookies:
   - Log into your Shopify admin
   - Open DevTools → Application → Cookies
   - Copy the values for each cookie listed above

3. (Optional) Set your store slug via environment variable:
   ```bash
   export SHOPIFY_STORE_SLUG="your-store-slug"
   ```

## Usage

```bash
node scraper.js
```

The scraper will:
1. Navigate to the Digital Downloads app
2. Scrape all products across paginated pages
3. For each product, open the variant picker modal and generate download links
4. Save results incrementally to `download_links.csv` and `download_links.json`

If interrupted, simply re-run — it will skip products that already have links in the JSON file.

## Output

- `download_links.csv` — CSV with columns: Product, Variant, Download Link
- `download_links.json` — JSON array of `{ product, variant, downloadLink }` objects

## Notes

- The scraper runs in non-headless mode (visible browser) due to Shopify's iframe/App Bridge architecture
- Session cookies expire after several hours — refresh them if you get 0 products
- Products without variants (sample packs, drum kits) are skipped automatically
- Each product with 12 variants takes ~2-3 minutes to process
