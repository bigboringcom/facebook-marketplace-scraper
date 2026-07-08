import { CheerioCrawler, log } from 'crawlee';
import { Actor } from 'apify';

await Actor.init();

const input = await Actor.getInput() || {};
const searchUrl = input.searchUrl || 'https://www.facebook.com/marketplace/category/vehicles';
const location = input.location || '';
const maxItems = input.maxItems || 100;
const maxRunTimeMinutes = input.maxRunTimeMinutes || 5;

let itemCount = 0;

const proxyConfiguration = await Actor.createProxyConfiguration({
    groups: ['RESIDENTIAL'],
    countryCode: 'US',
});

const crawler = new CheerioCrawler({
    maxRequestRetries: 3,
    maxConcurrency: 2,
    maxRequestsPerMinute: 20,
    proxyConfiguration,
    additionalMimeTypes: ['application/json'],
    preNavigationHooks: [
        (crawlingContext, gotOptions) => {
            gotOptions.headers = {
                ...gotOptions.headers,
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.9',
            };
        },
    ],
    async requestHandler({ $, request, body }) {
        if (itemCount >= maxItems) return;

        log.info(`Processing: ${request.url}`);

        // Facebook Marketplace renders via JS heavily but some data is in meta/script tags
        // Try to extract from structured data in page source
        const scriptTags = $('script[type="application/ld+json"]');
        scriptTags.each((_, el) => {
            if (itemCount >= maxItems) return false;
            try {
                const jsonData = JSON.parse($(el).html());
                const items = Array.isArray(jsonData) ? jsonData : [jsonData];
                for (const item of items) {
                    if (itemCount >= maxItems) break;
                    if (item['@type'] === 'Product' || item['@type'] === 'Offer') {
                        const record = {
                            id: item.sku || item.productID || '',
                            title: item.name || '',
                            price: item.offers?.price || item.price || '',
                            currency: item.offers?.priceCurrency || item.priceCurrency || 'USD',
                            description: (item.description || '').slice(0, 500),
                            condition: item.itemCondition || '',
                            category: item.category || '',
                            location: item.availableAtOrFrom?.address?.addressLocality || location || '',
                            imageUrl: item.image || '',
                            itemUrl: item.url || request.url,
                            sellerName: item.offers?.seller?.name || '',
                            sellerUrl: item.offers?.seller?.url || '',
                            datePosted: item.datePosted || '',
                            extractedAt: new Date().toISOString()
                        };
                        Actor.pushData(record);
                        itemCount++;
                    }
                }
            } catch (e) {
                // Not valid JSON-LD, skip
            }
        });

        // HTML heuristic fallback: look for marketplace listing cards
        const cards = $('[class*="marketplace"], [class*="listing"], [data-testid*="marketplace"], [class*="x1lliihq"]').find('a[href*="/marketplace/item/"]');

        const seenUrls = new Set();
        cards.each((_, el) => {
            if (itemCount >= maxItems) return false;

            const href = $(el).attr('href') || '';
            const fullUrl = href.startsWith('http') ? href : `https://www.facebook.com${href}`;
            
            if (seenUrls.has(fullUrl)) return;
            seenUrls.add(fullUrl);

            const card = $(el).closest('[class*="x1lliihq"], [class*="card"], div');
            const title = card.find('span[class*="x1lliihq"], [class*="title"]').first().text().trim();
            const price = card.find('span[class*="x193iq5w"], [class*="price"]').first().text().trim();
            const locationText = card.find('span[class*="x1cpjm7i"], [class*="location"]').last().text().trim();
            const img = card.find('img').first().attr('src') || '';

            if (title || price) {
                const record = {
                    id: href.match(/\/item\/(\d+)/)?.[1] || '',
                    title: title || 'Unknown',
                    price: price,
                    currency: '',
                    description: '',
                    condition: '',
                    category: '',
                    location: locationText || location || '',
                    imageUrl: img,
                    itemUrl: fullUrl,
                    sellerName: '',
                    sellerUrl: '',
                    datePosted: '',
                    extractedAt: new Date().toISOString()
                };

                Actor.pushData(record);
                itemCount++;
            }
        });

        // Also try to parse inline JSON data from page scripts (React state)
        $('script').each((_, el) => {
            if (itemCount >= maxItems) return false;
            const content = $(el).html() || '';
            
            // Look for marketplace item data in React hydration scripts
            const marketplaceMatches = content.matchAll(/"marketplace_listing_title":"([^"]+)".*?"listing_price":\{[^}]*"amount":"?(\d+\.?\d*)"?.*?"currency":"([^"]+)"/g);
            
            for (const match of marketplaceMatches) {
                if (itemCount >= maxItems) break;
                const record = {
                    id: '',
                    title: match[1] || '',
                    price: match[2] || '',
                    currency: match[3] || 'USD',
                    description: '',
                    condition: '',
                    category: '',
                    location: location || '',
                    imageUrl: '',
                    itemUrl: request.url,
                    sellerName: '',
                    sellerUrl: '',
                    datePosted: '',
                    extractedAt: new Date().toISOString()
                };
                Actor.pushData(record);
                itemCount++;
            }
        });

        if (itemCount > 0) {
            log.info(`✅ Extracted ${itemCount} marketplace listings`);
        } else {
            log.warning(`⚠️ No listings found. Facebook Marketplace is heavily JS-rendered. Consider using a browser-based approach.`);
        }
    }
});

// ─── GRACEFUL KILL SWITCH ───
const killTimer = setTimeout(() => {
    log.warning(`⏰ Maximum run time of ${maxRunTimeMinutes} minutes reached. Tearing down gracefully.`);
    crawler.teardown();
}, maxRunTimeMinutes * 60 * 1000);

log.info(`🚀 Facebook Marketplace Scraper starting (maxItems: ${maxItems})`);
await crawler.run([searchUrl]);

clearTimeout(killTimer);
await Actor.exit();
