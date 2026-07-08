# Facebook Marketplace Scraper

## What does this scraper do?
The **Facebook Marketplace Scraper** extracts product listings from Facebook Marketplace. It parses listings for product titles, prices, conditions, locations, seller information, and images. Works with category pages and search results.

## Why scrape Facebook Marketplace?
- **Deal Monitoring:** Automatically find underpriced items for resale or personal purchase.
- **Market Research:** Analyze local pricing trends for cars, electronics, furniture, and more.
- **Competitive Intelligence:** Track what local sellers are listing and at what price points.
- **Arbitrage Opportunities:** Compare Facebook Marketplace prices against other platforms (eBay, Craigslist, etc.).
- **Real Estate Research:** Monitor rental listings and property prices in specific areas.

## Important Note
Facebook Marketplace is heavily JavaScript-rendered. This actor uses a Cheerio-based approach which extracts data from structured data (JSON-LD), embedded scripts, and static HTML elements. For complete extraction of dynamically loaded content, a browser-based crawler may be needed for some listings.

## Input Parameters

| Field | Type | Description |
| ----- | ---- | ----------- |
| `searchUrl` | String | Facebook Marketplace URL (search results or category page) |
| `location` | String | Optional location fallback (e.g., "New York, NY") |
| `maxItems` | Integer | Maximum number of listings to scrape. Default: 100 |
| `maxRunTimeMinutes` | Integer | Graceful kill switch. Default: 5 minutes |

*Example Input:*
```json
{
    "searchUrl": "https://www.facebook.com/marketplace/category/vehicles",
    "location": "Los Angeles, CA",
    "maxItems": 50,
    "maxRunTimeMinutes": 10
}
```

## Output Example
```json
{
    "id": "1234567890",
    "title": "2019 Honda Civic - Low Miles",
    "price": "18500",
    "currency": "USD",
    "description": "Clean title, one owner, 45k miles...",
    "condition": "UsedCondition",
    "category": "Vehicles",
    "location": "Los Angeles, CA",
    "imageUrl": "https://scontent.xx.fbcdn.net/...",
    "itemUrl": "https://www.facebook.com/marketplace/item/1234567890",
    "sellerName": "John D.",
    "sellerUrl": "https://www.facebook.com/profile/...",
    "datePosted": "2026-07-05",
    "extractedAt": "2026-07-08T10:30:00.000Z"
}
```

## Pricing
This actor uses **Pay-Per-Result** pricing.
- **Price:** $0.005 per listing (~$5 per 1,000 listings)

## Graceful Kill Switch
Built-in safety mechanism prevents runaway costs. The scraper saves all collected data and shuts down cleanly when `maxRunTimeMinutes` is reached.
