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
    maxRequestsPerMinute: 15,
    proxyConfiguration,
    preNavigationHooks: [
        (crawlingContext, gotOptions) => {
            gotOptions.headers = {
                ...gotOptions.headers,
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.9',
                'Accept-Encoding': 'gzip, deflate, br',
                'Sec-Fetch-Dest': 'document',
                'Sec-Fetch-Mode': 'navigate',
                'Sec-Fetch-Site': 'none',
                'Sec-Fetch-User': '?1',
            };
        },
    ],
    async requestHandler({ $, request, body }) {
        if (itemCount >= maxItems) return;

        log.info(`Processing: ${request.url}`);
        const pageText = typeof body === 'string' ? body : $.html();

        // ─── METHOD 1: Extract from embedded JSON in script tags ───
        // Facebook embeds marketplace data in script tags as JSON
        const listingsFromJson = [];
        
        // Look for marketplace_listing_title patterns in the page source
        const titleRegex = /"marketplace_listing_title":"((?:[^"\\]|\\.)*)"/g;
        const priceRegex = /"formatted_amount":"((?:[^"\\]|\\.)*)"/g;
        const imageRegex = /"image":\{"uri":"((?:[^"\\]|\\.)*)"/g;
        const cityRegex = /"reverse_geocode":\{[^}]*"city":"((?:[^"\\]|\\.)*)"/g;
        const idRegex = /"listing_id":"(\d+)"/g;

        const titles = [...pageText.matchAll(titleRegex)].map(m => m[1]);
        const prices = [...pageText.matchAll(priceRegex)].map(m => m[1]);
        const images = [...pageText.matchAll(imageRegex)].map(m => m[1]);
        const cities = [...pageText.matchAll(cityRegex)].map(m => m[1]);
        const ids = [...pageText.matchAll(idRegex)].map(m => m[1]);

        // Pair them up (Facebook embeds listings in order)
        const count = Math.min(titles.length, maxItems - itemCount);
        for (let i = 0; i < count; i++) {
            if (itemCount >= maxItems) break;

            const title = titles[i] ? titles[i].replace(/\\u[\dA-F]{4}/gi, (match) => 
                String.fromCharCode(parseInt(match.replace('\\u', ''), 16))
            ) : '';

            const record = {
                id: ids[i] || '',
                title: title || 'Unknown',
                price: prices[i] || '',
                currency: 'USD',
                description: '',
                condition: '',
                category: '',
                location: cities[i] || location || '',
                imageUrl: (images[i] || '').replace(/\\\//g, '/'),
                itemUrl: ids[i] ? `https://www.facebook.com/marketplace/item/${ids[i]}/` : '',
                sellerName: '',
                sellerUrl: '',
                datePosted: '',
                extractedAt: new Date().toISOString()
            };

            await Actor.pushData(record);
            itemCount++;
        }

        if (itemCount > 0) {
            log.info(`✅ Extracted ${itemCount} listings from embedded JSON`);
        }

        // ─── METHOD 2: Extract from Open Graph meta tags (individual listings) ───
        if (itemCount === 0) {
            const ogTitle = $('meta[property="og:title"]').attr('content') || '';
            const ogDescription = $('meta[property="og:description"]').attr('content') || '';
            const ogImage = $('meta[property="og:image"]').attr('content') || '';
            const ogUrl = $('meta[property="og:url"]').attr('content') || request.url;

            // Extract price from og:title or description
            const priceMatch = (ogTitle + ' ' + ogDescription).match(/\$[\d,]+\.?\d*/);

            if (ogTitle && ogTitle !== 'Facebook') {
                const listingId = ogUrl.match(/\/item\/(\d+)/)?.[1] || '';
                const record = {
                    id: listingId,
                    title: ogTitle.replace(' | Facebook Marketplace', '').trim(),
                    price: priceMatch ? priceMatch[0] : '',
                    currency: 'USD',
                    description: ogDescription || '',
                    condition: '',
                    category: '',
                    location: location || '',
                    imageUrl: ogImage || '',
                    itemUrl: ogUrl,
                    sellerName: '',
                    sellerUrl: '',
                    datePosted: '',
                    extractedAt: new Date().toISOString()
                };

                await Actor.pushData(record);
                itemCount++;
                log.info(`✅ Extracted listing from OG tags: "${ogTitle}"`);
            }
        }

        // ─── METHOD 3: Extract JSON-LD structured data ───
        if (itemCount === 0) {
            $('script[type="application/ld+json"]').each((_, el) => {
                if (itemCount >= maxItems) return false;
                try {
                    const jsonData = JSON.parse($(el).html());
                    const items = Array.isArray(jsonData) ? jsonData : [jsonData];
                    for (const item of items) {
                        if (itemCount >= maxItems) break;
                        if (item['@type'] === 'Product' || item.name) {
                            const record = {
                                id: item.sku || item.productID || '',
                                title: item.name || '',
                                price: item.offers?.price || '',
                                currency: item.offers?.priceCurrency || 'USD',
                                description: (item.description || '').slice(0, 500),
                                condition: item.itemCondition || '',
                                category: item.category || '',
                                location: location || '',
                                imageUrl: item.image || '',
                                itemUrl: item.url || request.url,
                                sellerName: item.offers?.seller?.name || '',
                                sellerUrl: '',
                                datePosted: item.datePosted || '',
                                extractedAt: new Date().toISOString()
                            };
                            Actor.pushData(record);
                            itemCount++;
                        }
                    }
                } catch (e) { /* not valid JSON-LD */ }
            });
        }

        // ─── Find individual listing URLs to scrape ───
        if (itemCount === 0) {
            const listingLinks = new Set();
            $('a[href*="/marketplace/item/"]').each((_, el) => {
                const href = $(el).attr('href');
                if (href) {
                    const fullUrl = href.startsWith('http') ? href : `https://www.facebook.com${href}`;
                    listingLinks.add(fullUrl.split('?')[0]);
                }
            });

            if (listingLinks.size > 0) {
                const linksToAdd = [...listingLinks].slice(0, maxItems - itemCount);
                log.info(`Found ${listingLinks.size} listing links. Queuing ${linksToAdd.length} for scraping.`);
                await crawler.addRequests(linksToAdd.map(url => ({ url })));
            } else {
                log.warning(`⚠️ No listings found. Facebook Marketplace requires login for category/search pages. Try providing individual listing URLs (facebook.com/marketplace/item/<id>).`);
            }
        }
    }
});

// ─── GRACEFUL KILL SWITCH ───
const killTimer = setTimeout(() => {
    log.warning(`⏰ Maximum run time of ${maxRunTimeMinutes} minutes reached. Tearing down gracefully.`);
    crawler.teardown();
}, maxRunTimeMinutes * 60 * 1000);

log.info(`🚀 Facebook Marketplace Scraper starting (url: ${searchUrl}, maxItems: ${maxItems})`);
await crawler.run([searchUrl]);

clearTimeout(killTimer);
await Actor.exit();
