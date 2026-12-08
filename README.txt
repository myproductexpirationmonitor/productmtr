Monitoring

The app stores inventory in Supabase when configured. It uses anonymous Supabase Auth behind the scenes, so there is no login screen. Row-level security limits each browser's data to its own anonymous account. The anonymous session is saved in that browser; clearing browser storage or using a different device creates a different account and does not share inventory across devices.

Supabase setup
1. Create a Supabase project.
2. In Authentication settings, enable Anonymous Sign-Ins.
3. Open SQL Editor and run supabase-schema.sql.
4. In Project Settings > API, copy the Project URL and anon/public key into supabase-config.js. Never put a service_role key in browser code.
5. Open the app on localhost (VS Code Go Live) or an HTTPS host and refresh. Look for “Database connected” in the status banner.

The app migrates locally saved records into the new database for the current browser, then adds the 50 starter demo products if they are not present. Demo quantities and expiry dates are examples; replace them with actual inventory. Product photos load from Open Food Facts. New inventory records and edits/deletions are synchronized to Supabase; local storage remains as an offline cache.

The 50 starter products are not an inventory limit. Users can add as many products as needed. When adding products, use “Find product by name and photo.” The lookup can find a product even when the catalog has no photo; the product can still be saved. The “Choose file” camera/gallery input remains available.

Product photos from Open Food Facts link to their record for credit. Open Food Facts states that product images use a Creative Commons Attribution-ShareAlike license: https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/.

The service worker caches the app and photos after they load so they can be viewed offline after the first online visit. Installation requires HTTPS (or localhost).

The Python source remains the original standalone command-line version and is separate from the web app.
