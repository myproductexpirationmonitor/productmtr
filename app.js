const form = document.getElementById("product-form");
const productList = document.getElementById("product-list");
const searchInput = document.getElementById("search-input");
const statusFilter = document.getElementById("status-filter");
const submitButton = form.querySelector('button[type="submit"]');
const installButton = document.getElementById("install-button");
const appMessage = document.getElementById("app-message");
const imageInput = document.getElementById("product-image");
const photoPreview = document.getElementById("photo-preview");
const DEMO_PRODUCT_COUNT = 50;
const demoNotice = document.getElementById("demo-notice");
const photoMessage = document.getElementById("photo-message");
const photoLookupButton = document.getElementById("lookup-photo");
const productNameInput = document.getElementById("product-name");
let supabaseClient = null;
let databaseOwnerId = null;
let databaseReady = false;
let databaseWarning = "";


let products = [];
let editingProductId = null;
let installPrompt = null;
let matchedProduct = null;

function newProductId() {
    return window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function showMessage(message) {
    appMessage.textContent = message;
    appMessage.hidden = false;
}

function isAppInstalled() {
    return window.matchMedia("(display-mode: standalone)").matches ||
        window.navigator.standalone === true;
}

if (isAppInstalled()) {
    installButton.hidden = true;
} else {
    window.addEventListener("beforeinstallprompt", event => {
        event.preventDefault();
        installPrompt = event;
    });

    installButton.addEventListener("click", async () => {
        if (!installPrompt) {
            showMessage("In Chrome, open the ⋮ menu and choose Install app or Install page as app.");
            return;
        }

        installPrompt.prompt();
        const choice = await installPrompt.userChoice;
        installPrompt = null;

        if (choice.outcome === "accepted") {
            showMessage("App installation started.");
        }
    });

    window.addEventListener("appinstalled", () => {
        installPrompt = null;
        installButton.hidden = true;
        showMessage("The app is installed on this device.");
    });
}

try {
    const savedProducts = JSON.parse(localStorage.getItem("products")) || [];

    if (Array.isArray(savedProducts)) {
        products = savedProducts.map((product, index) => ({
            ...product,
            id: product.id ?? index + 1
        }));
    }
} catch {
    products = [];
}

async function loadDemoInventory() {
    if (products.some(product => product.demo)) {
        demoNotice.innerHTML = databaseReady
            ? "Database connected. Product data is syncing to Supabase."
            : (databaseWarning || "Supabase is not connected yet. Configure supabase-config.js to sync this inventory to your database.");
        return;
    }
    const sampleStart = new Date();
    const pages = [1, 2, 3, 4, 5];
    const catalog = [];
    for (const page of pages) {
        const endpoint = new URL("https://world.openfoodfacts.org/api/v2/search");
        endpoint.search = new URLSearchParams({
            countries_tags: "en:philippines",
            page_size: "100",
            page: String(page),
            fields: "code,product_name,brands,categories_tags,image_front_url"
        });
        const response = await fetch(endpoint, { headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error("Could not connect to the product photo catalog.");
        const data = await response.json();
        for (const item of data.products || []) {
            const photoUrl = item.image_front_url || item.image_url;
            const name = (item.product_name || item.brands || "").trim();
            if (!photoUrl || !name || /cadiz/i.test(`${name} ${item.brands || ""}`) || !item.code || catalog.some(product => product.code === item.code)) continue;
            const sampleDayOffset = catalog.length < 4 ? -2 - catalog.length : catalog.length < 8 ? catalog.length - 4 : 21 + (catalog.length % 60);
            catalog.push({
                id: newProductId(),
                code: item.code,
                name,
                category: (item.categories_tags || ["Philippine market"])[0].replace(/^en:/, "").replaceAll("-", " "),
                quantity: 1,
                expiryDate: new Date(sampleStart.getFullYear(), sampleStart.getMonth(), sampleStart.getDate() + sampleDayOffset).toISOString().slice(0, 10),
                image: photoUrl,
                photoSource: "Open Food Facts",
                demo: true
            });
            if (catalog.length === DEMO_PRODUCT_COUNT) break;
        }
        if (catalog.length === DEMO_PRODUCT_COUNT) break;
    }
    if (catalog.length < DEMO_PRODUCT_COUNT) throw new Error(`Only ${catalog.length} products with photos were found. Try again while online.`);
    products = [...products, ...catalog];
    saveProducts();
    try { await saveProductsToDatabase(); }
    catch (error) { databaseReady = false; databaseWarning = `Supabase could not save the inventory: ${error.message}`; }
    demoNotice.innerHTML = `<strong>50 demo products added.</strong> Replace the sample quantities and expiry dates with your actual inventory. Photos from <a href="https://world.openfoodfacts.org/" target="_blank" rel="noreferrer">Open Food Facts</a>. ${databaseReady ? "Inventory is connected to Supabase." : (databaseWarning || "Supabase is not connected; data is saved in this browser only.")}`;
    renderProducts();
}

function getDaysUntilExpiry(expiryDate) {
    const [year, month, day] = expiryDate.split("-").map(Number);
    const expiry = Date.UTC(year, month - 1, day);

    const todayDate = new Date();
    const today = Date.UTC(
        todayDate.getFullYear(),
        todayDate.getMonth(),
        todayDate.getDate()
    );

    return Math.round((expiry - today) / 86400000);
}

function getStatus(expiryDate) {
    const daysLeft = getDaysUntilExpiry(expiryDate);

    if (daysLeft < 0) {
        return { text: "Expired", className: "expired" };
    }

    if (daysLeft <= 7) {
        return { text: "Expiring soon", className: "soon" };
    }

    return { text: "Fresh", className: "fresh" };
}

function saveProducts() {
    localStorage.setItem("products", JSON.stringify(products));
}

function toDatabaseRow(product) {
    return {
        owner_id: databaseOwnerId,
        id: String(product.id),
        name: product.name,
        category: product.category || "",
        quantity: Number(product.quantity || 0),
        expiry_date: product.expiryDate,
        image: product.image || null,
        photo_source: product.photoSource || null,
        product_code: product.code ? String(product.code) : null,
        is_demo: Boolean(product.demo)
    };
}

function fromDatabaseRow(row) {
    return {
        id: row.id,
        name: row.name,
        category: row.category || "",
        quantity: Number(row.quantity),
        expiryDate: row.expiry_date,
        image: row.image || "",
        photoSource: row.photo_source || "",
        code: row.product_code || "",
        demo: Boolean(row.is_demo)
    };
}

async function saveProductsToDatabase() {
    if (!databaseReady || !products.length) return;
    const { error } = await supabaseClient.from("inventory_products").upsert(
        products.map(toDatabaseRow),
        { onConflict: "owner_id,id" }
    );
    if (error) throw error;
}

async function deleteProductFromDatabase(id) {
    if (!databaseReady) return;
    const { error } = await supabaseClient.from("inventory_products")
        .delete().eq("owner_id", databaseOwnerId).eq("id", String(id));
    if (error) throw error;
}

async function initializeDatabase() {
    const config = window.SUPABASE_CONFIG || {};
    if (!config.url || !config.anonKey || config.url.includes("YOUR_PROJECT") || config.anonKey.includes("YOUR_SUPABASE")) {
        databaseWarning = "Supabase is not configured yet. Add your project URL and anon key in supabase-config.js; this browser will use local storage until then.";
        return;
    }
    if (!window.supabase?.createClient) throw new Error("Could not load Supabase. Check your internet connection.");
    supabaseClient = window.supabase.createClient(config.url, config.anonKey);
    let { data: sessionData, error } = await supabaseClient.auth.getSession();
    if (error) throw error;
    if (!sessionData.session) {
        const result = await supabaseClient.auth.signInAnonymously();
        if (result.error) throw result.error;
        sessionData = { session: result.data.session };
    }
    databaseOwnerId = sessionData.session.user.id;
    const { data: rows, error: queryError } = await supabaseClient.from("inventory_products")
        .select("*").eq("owner_id", databaseOwnerId).order("created_at", { ascending: true });
    if (queryError) throw queryError;
    databaseReady = true;
    if (rows.length) {
        const remote = rows.map(fromDatabaseRow);
        const remoteIds = new Set(remote.map(item => String(item.id)));
        const localOnly = products.filter(item => !remoteIds.has(String(item.id)));
        products = [...remote, ...localOnly];
        saveProducts();
        if (localOnly.length) await saveProductsToDatabase();
        renderProducts();
    } else if (products.length) {
        products = products.map(item => ({ ...item, id: String(item.id) }));
        saveProducts();
        await saveProductsToDatabase();
    }
}

function readProductPhoto(file) {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
            const scale = Math.min(1, 720 / Math.max(image.width, image.height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(image.width * scale);
            canvas.height = Math.round(image.height * scale);
            canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL("image/jpeg", 0.76));
            URL.revokeObjectURL(image.src);
        };
        image.onerror = () => reject(new Error("Could not read this photo. Choose another image file."));
        image.src = URL.createObjectURL(file);
    });
}

imageInput.addEventListener("change", () => {
    matchedProduct = null;
    const file = imageInput.files[0];
    if (!file) { photoPreview.hidden = true; return; }
    if (!file.type.startsWith("image/")) { showMessage("Please choose an image file."); imageInput.value = ""; return; }
    photoPreview.src = URL.createObjectURL(file);
    photoPreview.hidden = false;
});

productNameInput.addEventListener("input", () => {
    if (!matchedProduct) return;
    matchedProduct = null;
    if (!imageInput.files[0]) { photoPreview.hidden = true; photoPreview.removeAttribute("src"); }
    photoMessage.hidden = true;
});

photoLookupButton.addEventListener("click", async () => {
    const query = productNameInput.value.trim();
    if (!query) { showMessage("Enter a product name first."); return; }
    photoLookupButton.disabled = true;
    photoMessage.hidden = false;
    photoMessage.textContent = "Searching for the product name and photo…";
    matchedProduct = null;
    if (!imageInput.files[0]) { photoPreview.hidden = true; photoPreview.removeAttribute("src"); }
    try {
        const endpoint = new URL("https://world.openfoodfacts.org/cgi/search.pl");
        endpoint.search = new URLSearchParams({ search_terms: query, json: "1", page_size: "20", fields: "code,product_name,brands,categories_tags,image_front_url" });
        const response = await fetch(endpoint, { headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error("Could not reach the product photo catalog.");
        const data = await response.json();
        const normalizedQuery = query.toLocaleLowerCase();
        const results = (data.products || []).filter(item => item.code && item.product_name);
        const match = results.find(item => item.product_name.trim().toLocaleLowerCase() === normalizedQuery)
            || results.find(item => item.product_name.toLocaleLowerCase().includes(normalizedQuery) || (item.brands || "").toLocaleLowerCase().includes(normalizedQuery));
        if (!match) throw new Error(`No matching product found for “${query}”. You can still add it manually.`);
        const matchCategory = (match.categories_tags || [""])[0].replace(/^en:/, "").replaceAll("-", " ");
        matchedProduct = { image: match.image_front_url || "", code: match.code, name: match.product_name, category: matchCategory };
        productNameInput.value = match.product_name;
        if (matchCategory) document.getElementById("product-category").value = matchCategory;
        photoPreview.src = matchedProduct.image;
        photoPreview.hidden = !matchedProduct.image;
        photoMessage.textContent = matchedProduct.image
            ? `Product found: ${match.product_name}${match.brands ? ` (${match.brands})` : ""}. Matching photo found.`
            : `Product found: ${match.product_name}${match.brands ? ` (${match.brands})` : ""}. No catalog photo is available; you can still add the product or choose your own photo.`;
    } catch (error) {
        photoMessage.textContent = error.message || "Product not found. You can still add it manually or choose a photo from your device.";
    } finally {
        photoLookupButton.disabled = false;
    }
});

function renderProducts() {
    productList.replaceChildren();

    let expiredCount = 0;
    let soonCount = 0;

    for (const product of products) {
        const status = getStatus(product.expiryDate);

        if (status.className === "expired") {
            expiredCount++;
        } else if (status.className === "soon") {
            soonCount++;
        }
    }

    const searchTerm = searchInput.value.trim().toLowerCase();
    const selectedStatus = statusFilter.value;

    const visibleProducts = products.filter(product => {
        const productText =
            `${product.name} ${product.category}`.toLowerCase();

        const matchesSearch = productText.includes(searchTerm);

        const matchesStatus =
            selectedStatus === "all" ||
            getStatus(product.expiryDate).className === selectedStatus;

        return matchesSearch && matchesStatus;
    });

    if (visibleProducts.length === 0) {
        if (products.length === 0) {
            productList.textContent =
                "No products yet. Add a product using the form.";
        } else {
            productList.textContent =
                "No products match your search or filter.";
        }
    }

    for (const product of visibleProducts) {
        const status = getStatus(product.expiryDate);

        const item = document.createElement("article");
        item.className = "product-item";

        const photoWrap = document.createElement("div");
        photoWrap.className = "product-photo-wrap";
        if (product.image) {
            const photo = document.createElement("img");
            photo.className = "product-photo";
            photo.alt = `${product.name} product photo`;
            photo.src = product.image;
            photoWrap.append(photo);
        } else {
            photoWrap.classList.add("no-photo");
            photoWrap.textContent = "No photo";
        }

        const name = document.createElement("h3");
        name.textContent = product.name;

        const details = document.createElement("p");
        details.textContent =
            `${product.category} · Quantity: ${product.quantity} · Expires: ${product.expiryDate}`;

        const badge = document.createElement("span");
        badge.className = `status-badge ${status.className}`;
        badge.textContent = status.text;

        const actions = document.createElement("div");
        actions.className = "product-actions";

        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.textContent = "Edit";
        editButton.dataset.action = "edit";
        editButton.dataset.id = product.id;

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.textContent = "Delete";
        deleteButton.dataset.action = "delete";
        deleteButton.dataset.id = product.id;

        actions.append(editButton, deleteButton);
        item.append(photoWrap, name, details, badge);
        if (product.photoSource) {
            const credit = document.createElement("a");
            credit.className = "photo-credit";
            credit.href = `https://world.openfoodfacts.org/product/${encodeURIComponent(product.code)}`;
            credit.target = "_blank";
            credit.rel = "noreferrer";
            credit.textContent = "Photo: Open Food Facts";
            item.append(credit);
        }
        item.append(actions);
        productList.append(item);
    }

    document.getElementById("total-count").textContent = products.length;
    document.getElementById("expired-count").textContent = expiredCount;
    document.getElementById("soon-count").textContent = soonCount;
    submitButton.textContent = editingProductId === null ? "Add product" : "Update product";
}

form.addEventListener("submit", async function (event) {
    event.preventDefault();
    const wasEditing = editingProductId !== null;

    const existingProduct = editingProductId === null ? null : products.find(product => product.id === editingProductId);
    let photoData = matchedProduct?.image || existingProduct?.image || "";
    let photoSource = matchedProduct?.image ? "Open Food Facts" : (existingProduct?.photoSource || "");
    let photoCode = matchedProduct?.code || existingProduct?.code || "";
    try {
        if (imageInput.files[0]) { photoData = await readProductPhoto(imageInput.files[0]); photoSource = ""; photoCode = ""; }
    } catch (error) { showMessage(error.message); return; }

    const productData = {
        name: matchedProduct?.name || productNameInput.value.trim(),
        category: matchedProduct?.category || document.getElementById("product-category").value.trim(),
        quantity: Number(document.getElementById("product-quantity").value),
        expiryDate: document.getElementById("product-expiry").value,
        image: photoData,
        photoSource,
        code: photoCode,
        demo: false
    };

    if (editingProductId === null) {
        products.push({
            id: newProductId(),
            ...productData
        });
    } else {
        products = products.map(product =>
            product.id === editingProductId
                ? { ...product, ...productData }
                : product
        );
    }

    saveProducts();
    let saveWarning = "";
    try { await saveProductsToDatabase(); }
    catch (error) { saveWarning = ` Saved locally, but the database could not be updated: ${error.message}`; }
    editingProductId = null;
    form.reset();
    photoPreview.hidden = true;
    photoPreview.removeAttribute("src");
    matchedProduct = null;
    photoMessage.hidden = true;
    renderProducts();
    showMessage(`${wasEditing ? "Product updated." : "Product added."}${saveWarning}`);
});

productList.addEventListener("click", function (event) {
    const button = event.target.closest("button[data-action]");

    if (!button) {
        return;
    }

    const productId = button.dataset.id;
    const product = products.find(item => String(item.id) === productId);

    if (!product) {
        return;
    }

    if (button.dataset.action === "delete") {
        products = products.filter(item => String(item.id) !== productId);
        saveProducts();
        deleteProductFromDatabase(productId).catch(error => showMessage(`Deleted on this device, but the database could not be updated: ${error.message}`));
        renderProducts();
        showMessage("Product deleted.");
    }

    if (button.dataset.action === "edit") {
        editingProductId = product.id;
        matchedProduct = null;
        photoMessage.hidden = true;

        document.getElementById("product-name").value = product.name;
        document.getElementById("product-category").value = product.category;
        document.getElementById("product-quantity").value = product.quantity;
        document.getElementById("product-expiry").value = product.expiryDate;
        imageInput.required = false;
        photoPreview.src = product.image || "";
        photoPreview.hidden = !product.image;

        submitButton.textContent = "Update product";
        form.scrollIntoView({ behavior: "smooth" });
    }
});
searchInput.addEventListener("input", renderProducts);
statusFilter.addEventListener("change", renderProducts);
renderProducts();
initializeDatabase()
    .catch(error => {
        databaseReady = false;
        databaseWarning = location.protocol === "file:"
            ? "Open this app with VS Code Go Live or an HTTPS host. The database and product photo services cannot connect from a file:// URL."
            : `Database connection failed: ${error.message}. Product data will remain available locally until the database is configured.`;
    })
    .then(() => loadDemoInventory())
    .catch(error => {
        demoNotice.textContent = `${databaseWarning ? `${databaseWarning} ` : ""}${error.message} An internet connection is required to load the 50 sample product photos.`;
        demoNotice.classList.add("is-error");
    });
if (
    "serviceWorker" in navigator &&
    (location.protocol === "https:" || location.hostname === "localhost")
) {
    window.addEventListener("load", function () {
        navigator.serviceWorker.register("./service-worker.js").catch(function (error) {
            console.error("Service worker registration failed:", error);
        });
    });
}
