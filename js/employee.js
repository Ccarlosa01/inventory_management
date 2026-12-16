let SCRIPT_URL = "";
let storeContext = null;
let wpmStartupReads = null;
let wpmStartupFailures = null;

let currentUser = null;
let inventory = [];
let batchEntries = [];
let allPalletData = [];
let breakersData = [];
let maxPallets = 0;
let customersData = {};
let orderItems = [];
let barcodeData = [];
let inventoryEntryScannedBarcode = "";
let inventoryEntryScanner = null;
let inventoryReportData = [];
let priceTags = [];
let selectedPriceTagIndex = 0;
let selectedPriceElement = "";
let priceTagSettings = {};
let favoritePriceTagFonts = [];

const PRICE_TAG_FONT_GROUPS = {
  "Sans Serif": [
    "Arimo",
    "Roboto",
    "Open Sans",
    "Montserrat",
    "Poppins",
    "Lato",
    "Raleway",
    "Nunito",
    "Work Sans",
    "Inter",
    "DM Sans"
  ],
  "Display / Condensed": [
    "Anton",
    "Oswald",
    "Bebas Neue",
    "Roboto Condensed",
    "Archivo Narrow",
    "Barlow Condensed",
    "Fjalla One",
    "League Spartan",
    "Abril Fatface",
    "Alfa Slab One"
  ],
  "Serif / Premium": [
    "Playfair Display",
    "Merriweather",
    "Lora",
    "Libre Baskerville",
    "Cormorant Garamond",
    "Crimson Pro"
  ],
  "System Fonts": [
    "Arial",
    "Impact"
  ]
};

const PRICE_TAG_FONTS = Object.values(PRICE_TAG_FONT_GROUPS).flat();

const PRICE_TAG_SERIF_FONTS = new Set([
  "Playfair Display",
  "Merriweather",
  "Lora",
  "Libre Baskerville",
  "Cormorant Garamond",
  "Crimson Pro"
]);

function getPriceTagFontStack(fontName) {
  const font = fontName || "Montserrat";

  if (font === "Arial") {
    return "Arial, Helvetica, sans-serif";
  }

  if (font === "Impact") {
    return "Impact, Haettenschweiler, 'Arial Narrow Bold', sans-serif";
  }

  const fallback = PRICE_TAG_SERIF_FONTS.has(font) ? "serif" : "sans-serif";

  // Use single quotes inside inline style attributes.
  return `'${font}', ${fallback}`;
}
let tastingsData = [];
let tastingViewMode = "list";
let editingTastingRowNumber = null;
let selectedTastingProducts = [];
let recountItems = [];
let selectedRecountItem = null;
let recountReportData = [];
let wineBoatMaxUnits = 0;
let wineBoatUnits = {};
let wineBoatLoading = false;
let wineBoatSaving = false;
let wineBoatClearing = false;
let weeklyBuysEntries = [];
let weeklyBuysWeekStart = "";
let weeklyBuysWeekEnd = "";
  

async function initializeEmployeeWorkspace() {
  const status=document.getElementById('workspaceStatus');
  const startedAt=performance.now();
  try {
    storeContext = await WPMStore.open();
    const accessCheckedAt=performance.now();
    SCRIPT_URL = storeContext.store.apiUrl;
    currentUser = {...storeContext.user, role:storeContext.role==='Admin'?'Manager':storeContext.role};
    document.getElementById('activeStoreLabel').textContent=storeContext.store.storeName+' ('+storeContext.store.storeId+')';
    document.getElementById('userInfo').textContent=`Logged in as ${currentUser.name} | ${storeContext.role}`;
    document.querySelectorAll('.manager-only').forEach(el=>{el.style.display=currentUser.role==='Manager'?'inline-block':'none';});
    const buttons=[...document.querySelectorAll('.tab-btn')];
    for(const btn of buttons){const id=btn.getAttribute('onclick').match(/showTab\('([^']+)'/)[1];btn.hidden=!WPMStore.canOpen(id,storeContext);btn.classList.remove('active');}
    document.querySelectorAll('.tab-section').forEach(el=>el.classList.remove('active'));
    document.getElementById('recountUploadCard').hidden=!storeContext.settings['Recount Entry'];
    document.getElementById('clearInventoryEntriesBtn').hidden=!WPMStore.canOpen('inventoryUpload',storeContext);
    const first=buttons.find(btn=>!btn.hidden);if(!first)throw Error('No operational modules are enabled for your account.');
    // Public endpoint identity was checked by WPMStore.open(); the authenticated
    // health call rechecks access and requests the optional one-time read bundle.
    status.textContent='Loading store inventory and enabled modules…';
    const probe=await storeFetch(SCRIPT_URL,{method:'POST',body:JSON.stringify({action:'wpmHealth',startup:true})});
    const health=await probe.json();
    const healthLoadedAt=performance.now();
    if(!health.success||String(health.storeId)!==String(storeContext.store.storeId)||health.version!=='2.0-store-1'||health.role!==storeContext.role)throw Error(health.message||'Store access changed or the endpoint is incorrect. Return to store selection and try again.');
    if(!storeContext.store.logoUrl)storeContext.store.logoUrl=health.defaultLogoUrl||'';
    storeContext.store.address=health.storeAddress||'';
    if(storeContext.settings['Tastings']){setupTastingMonthYear();populateTastingTimeDropdowns();}
    // The new backend returns data for enabled modules after ONE central authorization.
    // Older compatible deployments omit startupData; use bounded parallel reads instead.
    wpmStartupReads=health.startupData&&typeof health.startupData==='object'?new Map(Object.entries(health.startupData)):null;
    wpmStartupFailures=new Map();
    const jobs=[loadInventory];
    if(storeContext.settings['Pallet Management']||storeContext.settings['Catalog View']||storeContext.settings['Manipulate Pallets'])jobs.push(loadMaxPallets);
    if(storeContext.settings['Tastings'])jobs.push(loadTastings);
    if(storeContext.settings['Breakers'])jobs.push(loadBreakers);
    if(storeContext.settings['Customer Orders'])jobs.push(loadCustomers);
    if(storeContext.settings['Inventory Entry'])jobs.push(loadBarcodes);
    if(storeContext.settings['Price Tags'])jobs.push(loadPriceTagSettings,loadFavoritePriceTagFonts);
    if(storeContext.settings['Recount Entry'])jobs.push(loadRecountItems);
    try {
      // Load the catalog first, then independent reads. Existing loader functions
      // consume their bundled response through storeFetch, retaining the original rendering.
      await jobs.shift()();
      while(jobs.length) await Promise.all(jobs.splice(0,3).map(job=>job()));
    } finally {wpmStartupReads=null;}
    const failures=wpmStartupFailures;wpmStartupFailures=null;
    // Do not expose an incomplete workspace with an unavailable product catalog.
    if(failures.has('getInventory'))throw Error('Could not load the product catalog. '+failures.get('getInventory')+' Refresh to try again.');
    document.getElementById('employeeWorkspace').hidden=false;
    status.hidden=failures.size===0;
    if(failures.size){status.textContent='Some store data could not load: '+Array.from(failures.keys()).join(', ')+'. Refresh the page before using the affected tools.';status.classList.add('error');}
    showTab(first.getAttribute('onclick').match(/showTab\('([^']+)'/)[1],first,true);
    initializeEmployeeSidebar();
    console.info('[WPM startup] milliseconds', {access:Math.round(accessCheckedAt-startedAt),startupRequest:Math.round(healthLoadedAt-accessCheckedAt),renderAndFallback:Math.round(performance.now()-healthLoadedAt),total:Math.round(performance.now()-startedAt),bundled:!!health.startupData});
  } catch(error){wpmStartupReads=null;wpmStartupFailures=null;status.hidden=false;status.textContent=error.message||'Could not open store.';status.classList.add('error');}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initializeEmployeeWorkspace,{once:true});
else initializeEmployeeWorkspace();
async function storeFetch(url,options={}) {
  const action=!options.body?new URL(url).searchParams.get('action'):null;
  // Only startup GET-style reads may consume the transient snapshot. Writes and
  // all subsequent reads continue to use the authorized store request path.
  if(action&&wpmStartupReads&&wpmStartupReads.has(action)){
    const result=wpmStartupReads.get(action);wpmStartupReads.delete(action);
    if(wpmStartupFailures&&(!result||result.success!==true))wpmStartupFailures.set(action,result?.message||'Request failed.');
    return {json:async()=>result};
  }
  try{
    const res=await WPMStore.request(storeContext,url,options);
    if(action&&wpmStartupFailures){
      // Read a clone so original response remains available to the loader.
      const result=await res.clone().json();
      if(!result||result.success!==true)wpmStartupFailures.set(action,result?.message||'Request failed.');
    }
    return res;
  }catch(error){if(action&&wpmStartupFailures)wpmStartupFailures.set(action,error.message||'Request failed.');throw error;}
}
function showTab(tabId,btn,initial=false) {
  if(!storeContext||!WPMStore.canOpen(tabId,storeContext))return;
  if(inventoryEntryScanner&&tabId!=='inventoryEntry')stopInventoryScanner();
  clearAllMessages();document.querySelectorAll('.tab-section,.tab-btn').forEach(el=>el.classList.remove('active'));
  document.getElementById(tabId).classList.add('active');btn.classList.add('active');
  if(tabId==='catalog')loadAllPallets();if(tabId==='breakers'&&!initial)loadBreakers();if(tabId==='wineBoatStorage')loadWineBoatStorage();
  if(tabId==='weeklyBuys'){if(!weeklyBuysWeekStart)setupWeeklyBuys();else loadWeeklyBuys();}
}
function switchStore(){if(confirm('Return to store selection? Any unsaved form changes will be discarded.')){if(inventoryEntryScanner)stopInventoryScanner();location.href='select-store.html';}}
function logout(){if(inventoryEntryScanner)stopInventoryScanner();window.WPM.logout();}

async function loadMaxPallets() {
  try {
    const response = await storeFetch(`${SCRIPT_URL}?action=getMaxPallets`);
    const result = await response.json();

    if (result.success) {
      maxPallets = Number(result.maxPallets);
      document.getElementById("maxPalletInfo").textContent = `Pallet range: 1 through ${maxPallets}`;
      populatePalletDropdowns();
    } else {
      showMessage("loadMessage", result.message, "error");
    }
  } catch {
    showMessage("loadMessage", "Could not load maximum pallet count.", "error");
  }
}

function populatePalletDropdowns() {
  const palletSelect = document.getElementById("palletNumber");
  const palletFilter = document.getElementById("palletFilter");

  palletSelect.innerHTML = "";
  palletFilter.innerHTML = `<option value="">All Pallets</option>`;

  for (let i = 1; i <= maxPallets; i++) {
    const option1 = document.createElement("option");
    option1.value = String(i);
    option1.textContent = `Pallet ${i}`;
    palletSelect.appendChild(option1);

    const option2 = document.createElement("option");
    option2.value = String(i);
    option2.textContent = `Pallet ${i}`;
    palletFilter.appendChild(option2);
  }
}

function isValidPalletNumber(palletNumber) {
  const num = Number(palletNumber);
  return Number.isInteger(num) && num >= 1 && num <= maxPallets;
}

async function loadInventory() {
  try {
    const response = await storeFetch(`${SCRIPT_URL}?action=getInventory`);
    const result = await response.json();

    if (result.success) {
      inventory = result.inventory || [];
      populateInventoryDatalist();
    } else {
      showMessage("loadMessage", result.message, "error");
    }
  } catch {
    showMessage("loadMessage", "Could not load inventory.", "error");
  }
}

async function loadPallet() {
  const palletNumber = document.getElementById("palletNumber").value.trim();

  if (!isValidPalletNumber(palletNumber)) {
    showMessage("loadMessage", `Pallet must be between 1 and ${maxPallets}.`, "error");
    return;
  }

  try {
    showMessage("loadMessage", "Loading pallet...", "");

    const response = await storeFetch(
      `${SCRIPT_URL}?action=getPallet&palletNumber=${encodeURIComponent(palletNumber)}`
    );

    const result = await response.json();

    if (result.success) {
      batchEntries = result.palletItems || [];
      renderBatchTable();

      if (batchEntries.length) {
        showMessage("loadMessage", `Loaded ${batchEntries.length} product line(s) from pallet ${palletNumber}.`, "success");
      } else {
        showMessage("loadMessage", `Pallet ${palletNumber} is empty. You can start adding products.`, "success");
      }
    } else {
      showMessage("loadMessage", result.message, "error");
    }
  } catch {
    showMessage("loadMessage", "Could not load pallet.", "error");
  }
}

const searchInput = document.getElementById("productSearch");
const suggestionsBox = document.getElementById("suggestions");

searchInput.addEventListener("input", function () {
  const query = this.value.toLowerCase().trim();
  suggestionsBox.innerHTML = "";

  if (!query) {
    suggestionsBox.style.display = "none";
    return;
  }

  const matches = inventory.filter(item =>
    String(item.itemNo).toLowerCase().includes(query) ||
    String(item.description).toLowerCase().includes(query)
  ).slice(0, 20);

  if (!matches.length) {
    suggestionsBox.style.display = "none";
    return;
  }

  matches.forEach(item => {
    const div = document.createElement("div");
    div.className = "suggestion-item";
    div.textContent = `${item.itemNo} - ${item.description}`;
    div.onclick = () => addProductToBatch(item);
    suggestionsBox.appendChild(div);
  });

  suggestionsBox.style.display = "block";
});

function addProductToBatch(item) {
  const alreadyExists = batchEntries.some(entry =>
    String(entry.itemNo) === String(item.itemNo)
  );

  if (alreadyExists) {
    showMessage("saveMessage", "This product is already on the batch table.", "error");
    searchInput.value = "";
    suggestionsBox.style.display = "none";
    return;
  }

  batchEntries.push({
    itemNo: item.itemNo,
    description: item.description,
    bpc: item.bpc || "",
    cases: 0,
    looseBottles: 0,
    totalBottles: 0,
    notes: ""
  });

  searchInput.value = "";
  suggestionsBox.style.display = "none";
  renderBatchTable();
}

function renderBatchTable() {
  const tbody = document.getElementById("batchBody");
  tbody.innerHTML = "";

  if (!batchEntries.length) {
    tbody.innerHTML = `<tr><td colspan="8">No products added to this pallet yet.</td></tr>`;
    return;
  }

  batchEntries.forEach((entry, index) => {
    const bpc = Number(entry.bpc || 0);
    const cases = Number(entry.cases || 0);
    const loose = Number(entry.looseBottles || 0);
    entry.totalBottles = (bpc * cases) + loose;

    const tr = document.createElement("tr");

    tr.innerHTML = `
      <td>${entry.itemNo}</td>
      <td>${entry.description}</td>
      <td><input type="number" min="0" value="${entry.bpc || ""}" onchange="updateEntry(${index}, 'bpc', this.value)" /></td>
      <td><input type="number" min="0" value="${entry.cases || 0}" onchange="updateEntry(${index}, 'cases', this.value)" /></td>
      <td><input type="number" min="0" value="${entry.looseBottles || 0}" onchange="updateEntry(${index}, 'looseBottles', this.value)" /></td>
      <td>${entry.totalBottles}</td>
      <td><input value="${entry.notes || ""}" onchange="updateEntry(${index}, 'notes', this.value)" /></td>
      <td><button class="danger" onclick="removeEntry(${index})">Remove</button></td>
    `;

    tbody.appendChild(tr);
  });
}

function updateEntry(index, field, value) {
  if (["bpc", "cases", "looseBottles"].includes(field)) {
    batchEntries[index][field] = Number(value || 0);
  } else {
    batchEntries[index][field] = value;
  }

  renderBatchTable();
}

function removeEntry(index) {
  batchEntries.splice(index, 1);
  renderBatchTable();
}

async function submitBatch() {
  const palletNumber = document.getElementById("palletNumber").value.trim();

  if (!isValidPalletNumber(palletNumber)) {
    showMessage("saveMessage", `Pallet must be between 1 and ${maxPallets}.`, "error");
    return;
  }

  if (!batchEntries.length) {
    showMessage("saveMessage", "Add at least one product before submitting.", "error");
    return;
  }

  for (const entry of batchEntries) {
    if (!entry.bpc || Number(entry.bpc) <= 0) {
      showMessage("saveMessage", `BPC is required for ${entry.description}.`, "error");
      return;
    }
  }

  try {
    showMessage("saveMessage", "Submitting pallet batch...", "");

    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "savePalletBatch",
        palletNumber,
        entries: batchEntries,
        employeeName: currentUser.name,
        employeeUsername: currentUser.username
      })
    });

    const result = await response.json();

    if (result.success) {
      batchEntries = [];
      renderBatchTable();
      showMessage("saveMessage", "Full pallet batch saved successfully. Table cleared.", "success");
      await loadAllPallets();
    } else {
      showMessage("saveMessage", result.message, "error");
    }
  } catch {
    showMessage("saveMessage", "Could not submit pallet batch.", "error");
  }
}

async function loadAllPallets() {
  const loader = document.getElementById("catalogLoadingBar");

  try {
    if (loader) loader.style.display = "block";

    const response = await storeFetch(`${SCRIPT_URL}?action=getAllPallets`);
    const result = await response.json();

    if (result.success) {
      allPalletData = result.pallets || [];
      renderCatalog();
    } else {
      showMessage("totalsBox", result.message, "error");
    }
  } catch {
    showMessage("totalsBox", "Could not load pallet catalog.", "error");
  } finally {
    if (loader) loader.style.display = "none";
  }
}

function renderCatalog() {
  const tbody = document.getElementById("catalogBody");
  const totalsBox = document.getElementById("totalsBox");

  const search = document.getElementById("catalogSearch").value.toLowerCase().trim();
  const palletFilter = document.getElementById("palletFilter").value.trim();

  const filtered = allPalletData.filter(row => {
    const matchesSearch =
      String(row.itemNo).toLowerCase().includes(search) ||
      String(row.description).toLowerCase().includes(search) ||
      String(row.notes || "").toLowerCase().includes(search);

    const matchesPallet =
      !palletFilter || String(row.palletNumber).trim() === palletFilter;

    return matchesSearch && matchesPallet;
  });

  tbody.innerHTML = "";

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="10">No matching pallet products found.</td></tr>`;
    totalsBox.textContent = "No totals available.";
    return;
  }

  let totalCases = 0;
  let totalLooseBottles = 0;
  let totalBottles = 0;
  const uniquePallets = new Set();
  const uniqueItems = new Set();

  filtered.forEach(row => {
    totalCases += Number(row.cases || 0);
    totalLooseBottles += Number(row.looseBottles || 0);
    totalBottles += Number(row.totalBottles || 0);
    uniquePallets.add(String(row.palletNumber));
    uniqueItems.add(String(row.itemNo));

    const tr = document.createElement("tr");

    tr.innerHTML = `
      <td>${row.palletNumber}</td>
      <td>${row.itemNo}</td>
      <td>${row.description}</td>
      <td>${row.bpc}</td>
      <td>${row.cases}</td>
      <td>${row.looseBottles}</td>
      <td>${row.totalBottles}</td>
      <td>${row.notes || ""}</td>
      <td>${row.employeeName || ""}</td>
      <td>${formatTimestampEST(row.timestamp)}</td>
    `;

    tbody.appendChild(tr);
  });

  totalsBox.textContent =
    `Showing ${filtered.length} line(s) across ${uniquePallets.size} pallet(s). ` +
    `Unique products: ${uniqueItems.size}. ` +
    `Total cases: ${totalCases}. Loose bottles: ${totalLooseBottles}. Total bottles: ${totalBottles}.`;
}

async function clearCurrentPallet() {
  const palletNumber = document.getElementById("palletNumber").value.trim();

  if (!isValidPalletNumber(palletNumber)) {
    showMessage("loadMessage", `Pallet must be between 1 and ${maxPallets}.`, "error");
    return;
  }

  if (!confirm(`Are you sure you want to clear pallet ${palletNumber}?`)) return;

  try {
    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "clearPallet",
        palletNumber
      })
    });

    const result = await response.json();

    if (result.success) {
      batchEntries = [];
      renderBatchTable();
      showMessage("loadMessage", result.message, "success");
      await loadAllPallets();
    } else {
      showMessage("loadMessage", result.message, "error");
    }
  } catch {
    showMessage("loadMessage", "Could not clear pallet.", "error");
  }
}

async function clearMultiplePallets() {
  const raw = document.getElementById("clearPalletList").value.trim();

  const palletNumbers = raw
    .split(",")
    .map(p => p.trim())
    .filter(Boolean);

  if (!palletNumbers.length) {
    showMessage("clearMessage", "Enter at least one pallet number.", "error");
    return;
  }

  const invalid = palletNumbers.filter(p => !isValidPalletNumber(p));

  if (invalid.length) {
    showMessage("clearMessage", `Invalid pallet(s): ${invalid.join(", ")}. Must be between 1 and ${maxPallets}.`, "error");
    return;
  }

  if (!confirm(`Are you sure you want to clear pallets: ${palletNumbers.join(", ")}?`)) return;

  try {
    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "clearMultiplePallets",
        palletNumbers
      })
    });

    const result = await response.json();

    if (result.success) {
      document.getElementById("clearPalletList").value = "";
      showMessage("clearMessage", result.message, "success");
      await loadAllPallets();
    } else {
      showMessage("clearMessage", result.message, "error");
    }
  } catch {
    showMessage("clearMessage", "Could not clear selected pallets.", "error");
  }
}

async function swapPalletInformation() {
  const palletOneInput = document.getElementById("swapPalletOne");
  const palletTwoInput = document.getElementById("swapPalletTwo");

  const palletOne = String(palletOneInput.value || "").trim();
  const palletTwo = String(palletTwoInput.value || "").trim();

  if (!palletOne || !palletTwo) {
    showMessage(
      "swapPalletMessage",
      "Enter both target pallet numbers.",
      "error"
    );
    return;
  }

  if (!/^\d+$/.test(palletOne) || !/^\d+$/.test(palletTwo)) {
    showMessage(
      "swapPalletMessage",
      "Target pallet numbers must contain numbers only.",
      "error"
    );
    return;
  }

  if (!isValidPalletNumber(palletOne) || !isValidPalletNumber(palletTwo)) {
    showMessage(
      "swapPalletMessage",
      `Both pallet numbers must be between 1 and ${maxPallets}.`,
      "error"
    );
    return;
  }

  if (palletOne === palletTwo) {
    showMessage(
      "swapPalletMessage",
      "Choose two different pallet numbers.",
      "error"
    );
    return;
  }

  const confirmed = confirm(
    `Swap all pallet information between Pallet ${palletOne} and Pallet ${palletTwo}?`
  );

  if (!confirmed) return;

  try {
    showMessage(
      "swapPalletMessage",
      `Swapping Pallet ${palletOne} and Pallet ${palletTwo}...`,
      ""
    );

    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "swapPalletInformation",
        palletOne,
        palletTwo
      })
    });

    const result = await response.json();

    if (!result.success) {
      showMessage(
        "swapPalletMessage",
        result.message || "Could not swap pallet information.",
        "error"
      );
      return;
    }

    palletOneInput.value = "";
    palletTwoInput.value = "";

    showMessage(
      "swapPalletMessage",
      result.message,
      "success"
    );

    if (typeof loadAllPallets === "function") {
      await loadAllPallets();
    }

    const selectedPallet = String(
      document.getElementById("palletNumber")?.value || ""
    ).trim();

    if (
      selectedPallet === palletOne ||
      selectedPallet === palletTwo
    ) {
      if (typeof loadPallet === "function") {
        await loadPallet();
      }
    }

  } catch (error) {
    console.error(error);

    showMessage(
      "swapPalletMessage",
      "Could not swap pallet information.",
      "error"
    );
  }
}

async function uploadInventoryFile() {
  const fileInput = document.getElementById("inventoryFile");
  if (!fileInput) return; // Limitless upload card is optional.
  const file = fileInput.files[0];

  if (!file) {
    showMessage("inventoryUploadMessage", "Please choose an inventory file first.", "error");
    return;
  }

  if (currentUser.role !== "Manager") {
    showMessage("inventoryUploadMessage", "Only managers can upload inventory.", "error");
    return;
  }

  try {
    showMessage("inventoryUploadMessage", "Reading inventory file...", "");

    const data = await file.arrayBuffer();

    const workbook = XLSX.read(data, {
      type: "array"
    });

    const firstSheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[firstSheetName];

    const rows = XLSX.utils.sheet_to_json(worksheet, {
      header: 1,
      defval: ""
    });

    if (!rows.length) {
      showMessage("inventoryUploadMessage", "The uploaded file is empty.", "error");
      return;
    }

    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "replaceInventory",
        rows
      })
    });

    const result = await response.json();

    if (result.success) {
      showMessage("inventoryUploadMessage", result.message, "success");
      await loadInventory();
      fileInput.value = "";
    } else {
      showMessage("inventoryUploadMessage", result.message, "error");
    }

  } catch {
    showMessage("inventoryUploadMessage", "Could not upload inventory file.", "error");
  }
}

function showMessage(id, text, type) {
  const el = document.getElementById(id);
  if (!el) return; // Optional UI fields may be removed.
  el.textContent = text;
  el.className = `message ${type || ""}`;
}

function clearAllMessages() {
  const messageIds = [
    "loadMessage",
    "saveMessage",
    "totalsBox",
    "clearMessage",
    "inventoryUploadMessage",
    "barcodeUploadMessage",
    "breakerMessage",
    "orderMessage",
    "inventoryEntryMessage",
    "inventoryEntryProductInfo",
    "inventoryScannerMessage",
    "inventoryReportMessage",
    "recountInventoryUploadMessage",
    "recountEntryMessage",
    "recountLastSavedInfo",
    "recountReportMessage",
    "tastingMessage",
    "wineBoatMessage",
    "weeklyBuysMessage"
  ];

  messageIds.forEach(id => {
    const el = document.getElementById(id);

    if (el) {
      el.textContent = "";
      el.className = "message";
    }
  });

  document.querySelectorAll('[id^="wineBoatUnitMessage-"]').forEach(el => {
    el.textContent = "";
    el.className = "message";
  });
}

let selectedBreakerItem = null;

const breakerSearchInput = document.getElementById("breakerSearch");
const breakerSuggestionsBox = document.getElementById("breakerSuggestions");

breakerSearchInput.addEventListener("input", function () {
  const query = this.value.toLowerCase().trim();
  breakerSuggestionsBox.innerHTML = "";

  if (!query) {
    breakerSuggestionsBox.style.display = "none";
    return;
  }

  const matches = inventory.filter(item =>
    String(item.itemNo).toLowerCase().includes(query) ||
    String(item.description).toLowerCase().includes(query)
  ).slice(0, 20);

  if (!matches.length) {
    breakerSuggestionsBox.style.display = "none";
    return;
  }

  matches.forEach(item => {
    const div = document.createElement("div");
    div.className = "suggestion-item";
    div.textContent = `${item.itemNo} - ${item.description}`;
    div.onclick = () => selectBreakerProduct(item);
    breakerSuggestionsBox.appendChild(div);
  });

  breakerSuggestionsBox.style.display = "block";
});

function selectBreakerProduct(item) {
  selectedBreakerItem = item;

  breakerSearchInput.value = `${item.itemNo} - ${item.description}`;
  breakerSuggestionsBox.style.display = "none";

  document.getElementById("selectedBreakerProduct").textContent =
    `Selected: ${item.itemNo} | ${item.description}`;

  document.getElementById("costEa").value = Number(item.costEa || 0).toFixed(2);
  document.getElementById("breakerSalesRep").value = item.salesRep || "";
  document.getElementById("breakerVendor").value = item.vendor || "";

  const previousLog = breakersData.find(row =>
    String(row.itemNo).trim() === String(item.itemNo).trim()
  );

  if (previousLog) {
    document.getElementById("breakerQty").value = Number(previousLog.breaker || 0);
    document.getElementById("spoiledQty").value = Number(previousLog.spoiled || 0);
    document.getElementById("damagedLabelQty").value = Number(previousLog.damagedLabel || 0);

    showMessage("breakerMessage", "Previous breaker log found and auto-populated.", "success");
  } else {
    document.getElementById("breakerQty").value = 0;
    document.getElementById("spoiledQty").value = 0;
    document.getElementById("damagedLabelQty").value = 0;
    showMessage("breakerMessage", "", "");
  }

  calculateBreakerTotals();
}

function calculateBreakerTotals() {
  const breaker = Number(document.getElementById("breakerQty").value || 0);
  const spoiled = Number(document.getElementById("spoiledQty").value || 0);
  const damagedLabel = Number(document.getElementById("damagedLabelQty").value || 0);
  const costEa = Number(document.getElementById("costEa").value || 0);

  const quantity = breaker + spoiled + damagedLabel;
  const totalCost = quantity * costEa;

  document.getElementById("breakerQuantity").value = quantity;
  document.getElementById("totalCost").value = totalCost.toFixed(2);
}

async function saveBreakerEntry() {
  if (!selectedBreakerItem) {
    showMessage("breakerMessage", "Please select a product first.", "error");
    return;
  }

  const breaker = Number(document.getElementById("breakerQty").value || 0);
  const spoiled = Number(document.getElementById("spoiledQty").value || 0);
  const damagedLabel = Number(document.getElementById("damagedLabelQty").value || 0);
  const quantity = breaker + spoiled + damagedLabel;

  if (quantity <= 0) {
    await deleteBreaker(selectedBreakerItem.itemNo, false);
    showMessage("breakerMessage", "Entry removed because total is 0.", "success");
    clearBreakerForm();
    return;
  }

  const entry = {
    itemNo: selectedBreakerItem.itemNo,
    description: selectedBreakerItem.description,
    breaker,
    spoiled,
    damagedLabel,
    quantity,
    costEa: Number(document.getElementById("costEa").value || 0),
    totalCost: Number(document.getElementById("totalCost").value || 0),
    salesRep: document.getElementById("breakerSalesRep").value,
    vendor: document.getElementById("breakerVendor").value
  };

  try {
    showMessage("breakerMessage", "Saving breaker entry...", "");

    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "saveBreakerEntry",
        entry
      })
    });

    const result = await response.json();

    if (result.success) {
      showMessage("breakerMessage", result.message, "success");
      await loadBreakers();
      clearBreakerForm();
    } else {
      showMessage("breakerMessage", result.message, "error");
    }

  } catch {
    showMessage("breakerMessage", "Could not save breaker entry.", "error");
  }
}

function clearBreakerForm() {
  selectedBreakerItem = null;

  document.getElementById("breakerSearch").value = "";
  document.getElementById("selectedBreakerProduct").textContent = "";
  document.getElementById("breakerQty").value = 0;
  document.getElementById("spoiledQty").value = 0;
  document.getElementById("damagedLabelQty").value = 0;
  document.getElementById("breakerQuantity").value = "";
  document.getElementById("costEa").value = "";
  document.getElementById("totalCost").value = "";
  document.getElementById("breakerSalesRep").value = "";
  document.getElementById("breakerVendor").value = "";
}

async function loadBreakers() {
  try {
    const response = await storeFetch(`${SCRIPT_URL}?action=getBreakers`);
    const result = await response.json();

    if (result.success) {
      breakersData = result.breakers || [];
      populateBreakerFilters();
      renderBreakersTable();
    } else {
      showMessage("breakerMessage", result.message, "error");
    }
  } catch {
    showMessage("breakerMessage", "Could not load breakers log.", "error");
  }
}

function populateBreakerFilters() {
  const vendorFilter = document.getElementById("breakerVendorFilter");
  const repFilter = document.getElementById("breakerRepFilter");

  if (!vendorFilter || !repFilter) return;

  const currentVendor = vendorFilter.value;
  const currentRep = repFilter.value;

  const vendors = [...new Set(breakersData.map(row => String(row.vendor || "").trim()).filter(Boolean))].sort();
  const reps = [...new Set(breakersData.map(row => String(row.salesRep || "").trim()).filter(Boolean))].sort();

  vendorFilter.innerHTML = `<option value="">All Vendors</option>`;
  repFilter.innerHTML = `<option value="">All Sales Reps</option>`;

  vendors.forEach(vendor => {
    const option = document.createElement("option");
    option.value = vendor;
    option.textContent = vendor;
    vendorFilter.appendChild(option);
  });

  reps.forEach(rep => {
    const option = document.createElement("option");
    option.value = rep;
    option.textContent = rep;
    repFilter.appendChild(option);
  });

  vendorFilter.value = vendors.includes(currentVendor) ? currentVendor : "";
  repFilter.value = reps.includes(currentRep) ? currentRep : "";
}

function getFilteredBreakersData() {
  const vendorFilter = document.getElementById("breakerVendorFilter")?.value || "";
  const repFilter = document.getElementById("breakerRepFilter")?.value || "";

  return breakersData.filter(row => {
    const matchesVendor = !vendorFilter || String(row.vendor || "").trim() === vendorFilter;
    const matchesRep = !repFilter || String(row.salesRep || "").trim() === repFilter;
    return matchesVendor && matchesRep;
  });
}

function escapeForOnclick(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function renderBreakersTable() {
  const tbody = document.getElementById("breakersTableBody");
  const summary = document.getElementById("breakersSummary");

  if (!tbody) return;

  const filteredBreakers = getFilteredBreakersData();

  tbody.innerHTML = "";

  if (!filteredBreakers.length) {
    tbody.innerHTML = `<tr><td colspan="11">No broken products found for the selected filters.</td></tr>`;
    if (summary) {
      summary.textContent = "Total Broken Products: 0 | Total Cost: $0.00";
    }
    return;
  }

  let totalBrokenProducts = 0;
  let totalBreakerCost = 0;

  filteredBreakers.forEach(row => {
    totalBrokenProducts += Number(row.quantity || 0);
    totalBreakerCost += Number(row.totalCost || 0);
  });

  if (summary) {
    summary.textContent =
      `Total Broken Products: ${totalBrokenProducts} | Total Cost: $${totalBreakerCost.toFixed(2)}`;
  }

  filteredBreakers.forEach(row => {
    const tr = document.createElement("tr");

    tr.innerHTML = `
      <td>${row.itemNo}</td>
      <td>${row.description}</td>
      <td>${row.breaker}</td>
      <td>${row.spoiled}</td>
      <td>${row.damagedLabel}</td>
      <td>${row.quantity}</td>
      <td>${Number(row.costEa || 0).toFixed(2)}</td>
      <td>${Number(row.totalCost || 0).toFixed(2)}</td>
      <td>${row.salesRep || ""}</td>
      <td>${row.vendor || ""}</td>
      <td><button class="danger" onclick="deleteBreaker('${escapeForOnclick(row.itemNo)}')">Remove</button></td>
    `;

    tbody.appendChild(tr);
  });
}

async function deleteBreaker(itemNo, askConfirm = true) {
  if (askConfirm && !confirm(`Remove breaker entry for item ${itemNo}?`)) return;

  try {
    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "deleteBreakerEntry",
        itemNo
      })
    });

    const result = await response.json();

    if (result.success) {
      showMessage("breakerMessage", result.message || "Breaker entry removed.", "success");
      await loadBreakers();
    } else {
      showMessage("breakerMessage", result.message, "error");
    }

  } catch {
    showMessage("breakerMessage", "Could not delete breaker entry.", "error");
  }
}

function downloadBreakersExcel() {
  const exportData = getFilteredBreakersData();

  if (!exportData.length) {
    showMessage("breakerMessage", "No breaker entries available to download for the selected filters.", "error");
    return;
  }

  const rows = [
    [
      "ITEM NO.",
      "DESCRIPTION",
      "BREAKER",
      "SPOILED",
      "DAMAGED LABEL",
      "QUANTITY",
      "COST / EA",
      "TOTAL COST",
      "SALES REP",
      "VENDOR"
    ]
  ];

  exportData.forEach(row => {
    rows.push([
      row.itemNo,
      row.description,
      Number(row.breaker || 0),
      Number(row.spoiled || 0),
      Number(row.damagedLabel || 0),
      Number(row.quantity || 0),
      Number(row.costEa || 0),
      Number(row.totalCost || 0),
      row.salesRep || "",
      row.vendor || ""
    ]);
  });

  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  const workbook = XLSX.utils.book_new();

  XLSX.utils.book_append_sheet(workbook, worksheet, "Breakers");

  XLSX.writeFile(workbook, "breakers-log.xlsx");
}


document.addEventListener("click", function(e) {
  if (!e.target.closest(".order-search-wrap")) {
    document.querySelectorAll(".order-suggestions").forEach(box => {
      box.style.display = "none";
    });
  }
});


function formatTimestampEST(value) {
  if (!value) return "";

  const date = new Date(value);

  if (isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "numeric",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  }) + " EST";
}

async function loadCustomers() {
  const loader = document.getElementById("customerLoadingBar");

  try {
    if (loader) loader.style.display = "block";

    const res = await storeFetch(`${SCRIPT_URL}?action=getCustomers`);
    const data = await res.json();

    if (data.success) {
      customersData = data.customers || {};
      populateCustomerDatalist();
    }
  } catch {
    showMessage("orderMessage", "Could not load saved customers.", "error");
  } finally {
    if (loader) loader.style.display = "none";
  }
}

function populateCustomerDatalist() {
  const list = document.getElementById("customerNameList");
  if (!list) return;

  list.innerHTML = "";

  Object.values(customersData).forEach(customer => {
    const option = document.createElement("option");
    option.value = customer.name || "";
    list.appendChild(option);
  });
}

function populateInventoryDatalist() {
  const list = document.getElementById("inventoryDescriptions");
  if (!list) return;

  list.innerHTML = "";

  inventory.forEach(item => {
    const option = document.createElement("option");
    option.value = item.description || "";
    option.label = `${item.itemNo || ""} - ${item.description || ""}`;
    list.appendChild(option);
  });
}

function checkCustomerName() {
  const nameInput = document.getElementById("customerName");
  const name = nameInput.value.trim();

  if (!name) return;

  const customer = customersData[name.toLowerCase()];

  if (customer) {
    document.getElementById("prevOrder").value = formatTimestampEST(customer.previousOrderedOn);
    document.getElementById("phone").value = customer.phone || "";
    document.getElementById("address").value = customer.address || "";
    document.getElementById("apartment").value = customer.apartment || "";
    document.getElementById("zip").value = customer.zip || "";
    document.getElementById("paymentMethod").value = customer.paymentMethod || "";
    document.getElementById("cardLast4").value = customer.cardLast4 || "";
    document.getElementById("paymentStatus").value = customer.paymentStatus || "";
    document.getElementById("instructions").value = customer.instructions || "";
  
    orderItems = Array.isArray(customer.orderItems) ? customer.orderItems : [];
    renderOrderTable();
    calculateOrderTotals();
  
    showMessage("orderMessage", "Existing customer found. Latest order details loaded.", "success");
  } else {
    document.getElementById("prevOrder").value = "";
    showMessage("orderMessage", "New customer will be created when this order is submitted.", "success");
    alert("New customer will be created.");
  }
}

function addOrderRow() {
  orderItems.push({ itemNo: "", description: "", price: 0, qty: 1 });
  renderOrderTable();
}

function renderOrderTable() {
  const tbody = document.getElementById("orderTable");
  if (!tbody) return;

  tbody.innerHTML = "";

  if (!orderItems.length) {
    tbody.innerHTML = `<tr><td colspan="6">No products added yet.</td></tr>`;
    calculateOrderTotals();
    return;
  }

  orderItems.forEach((item, i) => {
    const price = Number(item.price || 0);
    const qty = Number(item.qty || 0);
    const total = price * qty;

    const tr = document.createElement("tr");

    tr.innerHTML = `
      <td class="readonly-field">${item.itemNo || ""}</td>
      <td>
        <div class="order-search-wrap">
          <input value="${escapeHtml(item.description || "")}" oninput="showOrderSuggestions(${i}, this.value)" autocomplete="off" />
          <div id="orderSuggestions-${i}" class="order-suggestions"></div>
        </div>
      </td>
      <td class="readonly-field">${price.toFixed(2)}</td>
      <td><input type="number" min="0" value="${qty}" onchange="updateOrderItem(${i}, 'qty', this.value)" /></td>
      <td class="readonly-field">${total.toFixed(2)}</td>
      <td><button class="danger" onclick="removeOrderItem(${i})">Remove</button></td>
    `;

    tbody.appendChild(tr);
  });

  calculateOrderTotals();
}

function updateOrderItem(i, field, value) {
  if (!orderItems[i]) return;

  if (field === "qty") {
    orderItems[i].qty = Number(value || 0);
  } else if (field === "description") {
    orderItems[i].description = value;

    const inv = findInventoryByDescription(value);

    if (inv) {
      selectOrderProduct(i, inv);
      return;
    } else {
      orderItems[i].itemNo = "";
      orderItems[i].price = 0;
    }
  }

  renderOrderTable();
}

function showOrderSuggestions(index, query) {
  if (!orderItems[index]) return;

  orderItems[index].description = query;

  const box = document.getElementById(`orderSuggestions-${index}`);
  if (!box) return;

  box.innerHTML = "";

  const cleanQuery = String(query || "").toLowerCase().trim();

  if (!cleanQuery) {
    orderItems[index].itemNo = "";
    orderItems[index].price = 0;
    box.style.display = "none";
    renderOrderTable();
    return;
  }

  const matches = inventory.filter(item =>
    String(item.description || "").toLowerCase().includes(cleanQuery) ||
    String(item.itemNo || "").toLowerCase().includes(cleanQuery)
  ).slice(0, 20);

  if (!matches.length) {
    orderItems[index].itemNo = "";
    orderItems[index].price = 0;
    box.style.display = "none";
    calculateOrderTotals();
    return;
  }

  matches.forEach(item => {
    const div = document.createElement("div");
    div.className = "order-suggestion-item";
    div.textContent = `${item.itemNo || ""} - ${item.description || ""}`;
    div.onclick = () => selectOrderProduct(index, item);
    box.appendChild(div);
  });

  box.style.display = "block";
}

function selectOrderProduct(index, item) {
  if (!orderItems[index]) return;

  orderItems[index].itemNo = item.itemNo || "";
  orderItems[index].description = item.description || "";
  orderItems[index].price = Number(item.basePrice || item.price || item.base || item["Base Price"] || 0);
  orderItems[index].qty = Number(orderItems[index].qty || 1);

  renderOrderTable();
}

function findInventoryByDescription(description) {
  const query = String(description || "").trim().toLowerCase();
  if (!query) return null;

  return inventory.find(item =>
    String(item.description || "").trim().toLowerCase() === query
  ) || null;
}

function removeOrderItem(i) {
  orderItems.splice(i, 1);
  renderOrderTable();
}

function calculateOrderTotals() {
  let subtotal = 0;

  orderItems.forEach(item => {
    subtotal += Number(item.price || 0) * Number(item.qty || 0);
  });

  const delivery = document.getElementById("delivery")?.checked ? 10 : 0;
  const tax = (subtotal + delivery) * 0.08875;
  const taxExemptValue = document.getElementById("taxExempt")?.checked ? -tax : 0;
  const total = subtotal + delivery + tax + taxExemptValue;

  document.getElementById("subtotal").textContent = subtotal.toFixed(2);
  document.getElementById("tax").textContent = tax.toFixed(2);
  document.getElementById("taxExemptAmount").textContent = taxExemptValue.toFixed(2);
  document.getElementById("grandTotal").textContent = total.toFixed(2);
}

async function saveCustomerOrder() {
  const name = document.getElementById("customerName").value.trim();

  if (!name) {
    showMessage("orderMessage", "Customer name is required.", "error");
    return;
  }

  if (!orderItems.length) {
    showMessage("orderMessage", "Add at least one product to the order.", "error");
    return;
  }

  const invalidItem = orderItems.find(item => !item.itemNo || !item.description || Number(item.qty || 0) <= 0);

  if (invalidItem) {
    showMessage("orderMessage", "Every order line must have a valid product and quantity.", "error");
    return;
  }

  const payload = {
    action: "saveCustomerOrder",
    name,
    phone: document.getElementById("phone").value.trim(),
    address: document.getElementById("address").value.trim(),
    apartment: document.getElementById("apartment").value.trim(),
    zip: document.getElementById("zip").value.trim(),
    paymentMethod: document.getElementById("paymentMethod").value.trim(),
    cardLast4: document.getElementById("cardLast4").value.trim(),
    paymentStatus: document.getElementById("paymentStatus").value.trim(),
    instructions: document.getElementById("instructions").value.trim(),
    items: orderItems,
    subtotal: Number(document.getElementById("subtotal").textContent || 0),
    delivery: document.getElementById("delivery").checked ? 10 : 0,
    tax: Number(document.getElementById("tax").textContent || 0),
    taxExempt: Number(document.getElementById("taxExemptAmount").textContent || 0),
    total: Number(document.getElementById("grandTotal").textContent || 0)
  };

  try {
    showMessage("orderMessage", "Saving customer order...", "");

    const res = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify(payload)
    });

    const result = await res.json();

    if (result.success) {
      showMessage("orderMessage", result.message || "Customer order saved successfully.", "success");
      await loadCustomers();
      clearCustomerOrderForm();
    } else {
      showMessage("orderMessage", result.message || "Could not save customer order.", "error");
    }
  } catch {
    showMessage("orderMessage", "Could not save customer order.", "error");
  }
}

function clearCustomerOrderForm() {
  document.getElementById("customerName").value = "";
  document.getElementById("prevOrder").value = "";
  document.getElementById("phone").value = "";
  document.getElementById("address").value = "";
  document.getElementById("apartment").value = "";
  document.getElementById("zip").value = "";
  document.getElementById("paymentMethod").value = "";
  document.getElementById("cardLast4").value = "";
  document.getElementById("paymentStatus").value = "";
  document.getElementById("instructions").value = "";
  document.getElementById("delivery").checked = true;
  document.getElementById("taxExempt").checked = false;
  orderItems = [];
  renderOrderTable();
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function printCustomerOrder() {
  const name = document.getElementById("customerName").value || "";
  const phone = document.getElementById("phone").value || "";
  const address = document.getElementById("address").value || "";
  const apartment = document.getElementById("apartment").value || "";
  const zip = document.getElementById("zip").value || "";
  const instructions = document.getElementById("instructions").value || "";

  const subtotal = document.getElementById("subtotal").textContent;
  const delivery = document.getElementById("delivery").checked ? "10.00" : "0.00";
  const tax = document.getElementById("tax").textContent;
  const taxExempt = document.getElementById("taxExemptAmount").textContent;
  const total = document.getElementById("grandTotal").textContent;

  let itemRows = "";

  orderItems.forEach(item => {
    const lineTotal = Number(item.price || 0) * Number(item.qty || 0);

    itemRows += `
      <tr>
        <td>${item.itemNo || ""}</td>
        <td>${item.description || ""}</td>
        <td>$${Number(item.price || 0).toFixed(2)}</td>
        <td>${item.qty || 0}</td>
        <td>$${lineTotal.toFixed(2)}</td>
      </tr>
    `;
  });

  const printWindow = window.open("", "_blank");

  printWindow.document.write(`
    <html>
      <head>
        <title>Customer Order</title>
        <style>
          body {
            font-family: Arial, sans-serif;
            padding: 30px;
            color: #111;
          }

          h1 {
            margin-bottom: 10px;
          }

          .section {
            margin-bottom: 24px;
          }

          table {
            width: 100%;
            border-collapse: collapse;
            margin-top: 12px;
          }

          th, td {
            border-bottom: 1px solid #ddd;
            padding: 8px;
            text-align: left;
            font-size: 14px;
          }

          th {
            background: #f4f4f4;
          }

          .totals {
            max-width: 350px;
            margin-left: auto;
            margin-top: 20px;
          }

          .total-line {
            display: flex;
            justify-content: space-between;
            padding: 6px 0;
            border-bottom: 1px solid #eee;
          }

          .grand-total {
            font-size: 18px;
            font-weight: bold;
            border-top: 2px solid #111;
            margin-top: 8px;
            padding-top: 10px;
          }

          @media print {
            button {
              display: none;
            }
          }
        </style>
      </head>

      <body>
        <h1>Customer Order</h1>

        <div class="section">
          <p><strong>Name:</strong> ${name}</p>
          <p><strong>Phone Number:</strong> ${phone}</p>
          <p><strong>Address:</strong> ${address}</p>
          <p><strong>Apartment:</strong> ${apartment}</p>
          <p><strong>Zip Code:</strong> ${zip}</p>
          <p><strong>Special Instructions:</strong> ${instructions}</p>
        </div>

        <div class="section">
          <h2>Ordered Items</h2>
          <table>
            <thead>
              <tr>
                <th>Item No.</th>
                <th>Description</th>
                <th>Price</th>
                <th>Quantity</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              ${itemRows || `<tr><td colspan="5">No items added.</td></tr>`}
            </tbody>
          </table>
        </div>

        <div class="totals">
          <div class="total-line">
            <span>Subtotal</span>
            <strong>$${subtotal}</strong>
          </div>

          <div class="total-line">
            <span>Delivery</span>
            <strong>$${delivery}</strong>
          </div>

          <div class="total-line">
            <span>Tax</span>
            <strong>$${tax}</strong>
          </div>

          <div class="total-line">
            <span>Tax Exempt</span>
            <strong>$${taxExempt}</strong>
          </div>

          <div class="total-line grand-total">
            <span>Total</span>
            <strong>$${total}</strong>
          </div>
        </div>

        <script>
          window.onload = function() {
            window.print();
          };
        <\/script>
      </body>
    </html>
  `);

  printWindow.document.close();
}

function showCustomerSuggestions(query = "") {
  const box = document.getElementById("customerSuggestions");
  if (!box) return;

  box.innerHTML = "";

  const normalizedQuery = String(query || "").toLowerCase().trim();

  const matches = Object.values(customersData)
    .filter(c => {
      if (!normalizedQuery) return true;
      return String(c.name || "").toLowerCase().includes(normalizedQuery);
    })
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")))
    .slice(0, 50);

  if (!matches.length) {
    box.style.display = "none";
    return;
  }

  matches.forEach(customer => {
    const div = document.createElement("div");
    div.className = "order-suggestion-item";
    div.textContent = customer.name;
    div.onmousedown = (e) => {
      e.preventDefault();
      selectCustomer(customer);
    };
    box.appendChild(div);
  });

  box.style.display = "block";
}
  
function selectCustomer(customer) {
  document.getElementById("customerName").value = customer.name;
  document.getElementById("customerSuggestions").style.display = "none";

  // Autofill fields
  document.getElementById("prevOrder").value = formatTimestampEST(customer.previousOrderedOn);
  document.getElementById("phone").value = customer.phone || "";
  document.getElementById("address").value = customer.address || "";
  document.getElementById("apartment").value = customer.apartment || "";
  document.getElementById("zip").value = customer.zip || "";
  document.getElementById("paymentMethod").value = customer.paymentMethod || "";
  document.getElementById("cardLast4").value = customer.cardLast4 || "";
  document.getElementById("paymentStatus").value = customer.paymentStatus || "";
  document.getElementById("instructions").value = customer.instructions || "";

  // Load previous order items
  orderItems = Array.isArray(customer.orderItems) ? customer.orderItems : [];
  renderOrderTable();
  calculateOrderTotals();

  showMessage("orderMessage", "Existing customer loaded.", "success");
}

function handleCustomerBlur() {
  setTimeout(() => {
    const box = document.getElementById("customerSuggestions");
    if (box) box.style.display = "none";

    const name = document.getElementById("customerName").value.trim();
    if (!name) return;

    const customer = customersData[name.toLowerCase()];

    if (!customer) {
      showMessage("orderMessage", "New customer will be created when this order is submitted.", "success");
    }
  }, 150);
}

function clearCustomerOrder() {
  if (!confirm("Clear all customer order data?")) return;

  // Reset text fields
  document.getElementById("customerName").value = "";
  document.getElementById("prevOrder").value = "";
  document.getElementById("phone").value = "";
  document.getElementById("address").value = "";
  document.getElementById("apartment").value = "";
  document.getElementById("zip").value = "";
  document.getElementById("paymentMethod").value = "";
  document.getElementById("cardLast4").value = "";
  document.getElementById("paymentStatus").value = "";
  document.getElementById("instructions").value = "";

  // Reset order items
  orderItems = [];
  renderOrderTable();

  // Reset totals
  document.getElementById("subtotal").textContent = "0.00";
  document.getElementById("tax").textContent = "0.00";
  document.getElementById("taxExemptAmount").textContent = "0.00";
  document.getElementById("grandTotal").textContent = "0.00";

  // Reset checkboxes
  document.getElementById("delivery").checked = true;
  document.getElementById("taxExempt").checked = false;

  // Clear messages
  showMessage("orderMessage", "Order cleared.", "success");
}

async function loadBarcodes() {
  try {
    const response = await storeFetch(`${SCRIPT_URL}?action=getBarcodes`);
    const result = await response.json();

    if (result.success) {
      barcodeData = result.barcodes || [];
    } else {
      showMessage("inventoryEntryMessage", result.message, "error");
    }
  } catch {
    showMessage("inventoryEntryMessage", "Could not load barcode data.", "error");
  }
}

async function startInventoryScanner() {
  const box = document.getElementById("inventoryScannerBox");

  box.style.display = "block";
  showMessage("inventoryScannerMessage", "Starting camera...", "");

  try {
    inventoryEntryScanner = new ZXing.BrowserMultiFormatReader();

    const devices = await inventoryEntryScanner.listVideoInputDevices();

    if (!devices.length) {
      showMessage("inventoryScannerMessage", "No camera found.", "error");
      return;
    }

    const backCamera = devices.find(device =>
      device.label.toLowerCase().includes("back") ||
      device.label.toLowerCase().includes("rear")
    ) || devices[0];

    inventoryEntryScanner.decodeFromVideoDevice(
      backCamera.deviceId,
      "inventoryScannerPreview",
      (result, err) => {
        if (result) {
          handleInventoryBarcode(result.text);
          stopInventoryScanner();
        }
      }
    );

    showMessage("inventoryScannerMessage", "Camera ready. Point at the barcode.", "success");

  } catch {
    showMessage("inventoryScannerMessage", "Could not start scanner.", "error");
  }
}

function stopInventoryScanner() {
  if (inventoryEntryScanner) {
    inventoryEntryScanner.reset();
    inventoryEntryScanner = null;
  }

  document.getElementById("inventoryScannerBox").style.display = "none";
}

function handleInventoryBarcode(scannedCode) {
  inventoryEntryScannedBarcode = String(scannedCode ?? "").trim();
  const normalizedScannedCode = normalizeBarcode(scannedCode);

  const barcodeMatch = barcodeData.find(row =>
    normalizeBarcode(row.barcode) === normalizedScannedCode
  );

  const itemNoInput =
    document.getElementById("inventoryEntryItemNo");

  if (!barcodeMatch || !barcodeMatch.itemNo) {
    itemNoInput.value = "";

    showMessage(
      "inventoryEntryProductInfo",
      `No Item No. was found for barcode ${scannedCode}. Please enter the Item No. manually.`,
      "error"
    );

    return;
  }

  // Display the corresponding Item No., never the scanned barcode.
  itemNoInput.value = String(barcodeMatch.itemNo).trim();

  showMessage(
    "inventoryEntryProductInfo",
    `Matched: ${barcodeMatch.itemNo} - ${barcodeMatch.description || ""}`,
    "success"
  );
}

async function submitInventoryEntry() {
  const itemNo = document.getElementById("inventoryEntryItemNo").value.trim();
  const floor = Number(document.getElementById("floorCount").value || 0);
  const steel = Number(document.getElementById("steelCount").value || 0);
  const behindSteel = Number(document.getElementById("behindSteelCount").value || 0);

  if (!itemNo) {
    showMessage("inventoryEntryMessage", "Item No. is required.", "error");
    return;
  }

  try {
    showMessage("inventoryEntryMessage", "Saving inventory entry...", "");

    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "saveInventoryEntry",
        barcode: inventoryEntryScannedBarcode,
        itemNo,
        floor,
        steel,
        behindSteel
      })
    });

    const result = await response.json();

    if (result.success) {
      showMessage("inventoryEntryMessage", result.message, "success");
      clearInventoryEntryForm();
    } else {
      showMessage("inventoryEntryMessage", result.message, "error");
    }

  } catch {
    showMessage("inventoryEntryMessage", "Could not save inventory entry.", "error");
  }
}

function clearInventoryEntryForm() {
  inventoryEntryScannedBarcode = "";
  document.getElementById("inventoryEntryItemNo").value = "";
  document.getElementById("floorCount").value = 0;
  document.getElementById("steelCount").value = 0;
  document.getElementById("behindSteelCount").value = 0;
  document.getElementById("inventoryEntryProductInfo").textContent = "";
}

async function uploadBarcodeFile(){
  const input=document.getElementById('barcodeFile');if(currentUser.role!=='Manager')return;
  if(!input.files[0]){showMessage('barcodeUploadMessage','Choose a barcode file first.','error');return;}
  try{
    const wb=XLSX.read(await input.files[0].arrayBuffer(),{type:'array'});
    const ws=wb.Sheets[wb.SheetNames[0]];
    const rows=XLSX.utils.sheet_to_json(ws,{header:1,defval:'',raw:false,range:0,blankrows:false});
    const headers=(rows[0]||[]).map(v=>String(v).trim().toLowerCase());
    const indices=['sku','description','upc'].map(k=>headers.indexOf(k));
    if(indices.some(i=>i<0))throw Error('Barcode file must have SKU, Description, UPC headers.');
    const data=rows.slice(1).map(r=>indices.map(i=>String(r[i]??'').trim())).filter(r=>r.some(Boolean));
    if(!data.length||data.some(r=>!r[0]||!/^\d+$/.test(r[2])))throw Error('Every barcode row needs a SKU and numeric UPC. Format the UPC column as text to preserve leading zeros.');
    const response=await storeFetch(SCRIPT_URL,{method:'POST',body:JSON.stringify({action:'replaceBarcodes',rows:[['SKU','Description','UPC'],...data]})});
    const result=await response.json();if(!result.success)throw Error(result.message);showMessage('barcodeUploadMessage',result.message,'success');await loadBarcodes();input.value='';
  }catch(e){showMessage('barcodeUploadMessage',e.message,'error');}
}

async function generateInventoryReport() {
  if (currentUser.role !== "Manager") {
    showMessage("inventoryReportMessage", "Only managers can generate this report.", "error");
    return;
  }

  try {
    showMessage("inventoryReportMessage", "Generating inventory report...", "");

    const response = await storeFetch(`${SCRIPT_URL}?action=generateInventoryReport`);
    const result = await response.json();

    if (result.success) {
      inventoryReportData = result.report || [];
      renderInventoryReportTable();
      showMessage("inventoryReportMessage", result.message, "success");
    } else {
      showMessage("inventoryReportMessage", result.message, "error");
    }

  } catch {
    showMessage("inventoryReportMessage", "Could not generate inventory report.", "error");
  }
}

function renderInventoryReportTable() {
  const head = document.getElementById("inventoryReportHead");
  const body = document.getElementById("inventoryReportBody");

  if (!head || !body) return;

  head.innerHTML = "";
  body.innerHTML = "";

  if (!inventoryReportData.length) {
    body.innerHTML = `<tr><td>No report generated yet.</td></tr>`;
    return;
  }

  const headers = inventoryReportData[0];
  const rows = inventoryReportData.slice(1);

  const headerRow = document.createElement("tr");

  headers.forEach(header => {
    const th = document.createElement("th");
    th.textContent = header;
    headerRow.appendChild(th);
  });

  head.appendChild(headerRow);

  if (!rows.length) {
    body.innerHTML = `<tr><td colspan="${headers.length}">No inventory report rows found.</td></tr>`;
    return;
  }

  rows.slice(0, 250).forEach(row => {
    const tr = document.createElement("tr");

    row.forEach((cell, index) => {
      const td = document.createElement("td");
      const header = headers[index];
      const val = Number(cell || 0);

      if (
        header === "Avg Cost" ||
        header === "Base Price" ||
        header === "Gross M" ||
        header === "Gross M %"
      ) {
        td.textContent = val.toFixed(2);
      } else if (header === "Cost Variance") {
        td.textContent = `$${val.toFixed(2)}`;
      } else {
        td.textContent = cell;
      }

      if (header === "Count Variance" || header === "Cost Variance") {
        if (val > 0) {
          td.style.background = "#e6f7ec";
          td.style.color = "#0a7a2f";
          td.style.fontWeight = "bold";
        } else if (val < 0) {
          td.style.background = "#fdeaea";
          td.style.color = "#b00020";
          td.style.fontWeight = "bold";
        }
      }

      tr.appendChild(td);
    });

    body.appendChild(tr);
  });
}
  
async function downloadInventoryReportExcel() {
  if (!inventoryReportData.length) {
    showMessage("inventoryReportMessage", "Generate the report first before downloading.", "error");
    return;
  }

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet("Inventory Report");

  inventoryReportData.forEach(row => {
    worksheet.addRow(row);
  });

  const headerRow = worksheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFF4F6F8" }
  };

  const headers = inventoryReportData[0];
  const countVarianceCol = headers.indexOf("Count Variance") + 1;
  const costVarianceCol = headers.indexOf("Cost Variance") + 1;

  worksheet.columns.forEach(column => {
    column.width = 18;
  });

  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    [countVarianceCol, costVarianceCol].forEach(colNumber => {
      if (colNumber <= 0) return;

      const cell = row.getCell(colNumber);
      const value = Number(cell.value || 0);

      if (value > 0) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFE6F7EC" }
        };
        cell.font = {
          color: { argb: "FF0A7A2F" },
          bold: true
        };
      } else if (value < 0) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFFDEAEA" }
        };
        cell.font = {
          color: { argb: "FFB00020" },
          bold: true
        };
      }
    });
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });

  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "inventory-report.xlsx";
  link.click();

  URL.revokeObjectURL(link.href);
}

let sortAscending = true;

function sortByCountVariance() {
  if (!inventoryReportData.length) return;

  const headers = inventoryReportData[0];
  const index = headers.indexOf("Count Variance");

  const sortedRows = inventoryReportData.slice(1).sort((a, b) => {
    return sortAscending
      ? Number(a[index] || 0) - Number(b[index] || 0)
      : Number(b[index] || 0) - Number(a[index] || 0);
  });

  sortAscending = !sortAscending;

  inventoryReportData = [headers, ...sortedRows];
  renderInventoryReportTable();
}

async function clearInventoryEntries() {
  if (!confirm("Are you sure you want to clear ALL inventory entries? This cannot be undone.")) {
    return;
  }

  try {
    showMessage("inventoryEntryMessage", "Clearing entries...", "");

    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "clearInventoryEntries",
        role: currentUser.role
      })
    });

    const result = await response.json();

    if (result.success) {
      showMessage("inventoryEntryMessage", result.message, "success");
      clearInventoryEntryForm();
    } else {
      showMessage("inventoryEntryMessage", result.message, "error");
    }

  } catch {
    showMessage("inventoryEntryMessage", "Could not clear entries.", "error");
  }
}

function generatePriceTagBuilders() {
  const count = Number(document.getElementById("priceTagCount").value || 1);

  priceTags = [];

  for (let i = 0; i < count; i++) {
    priceTags.push(createBlankPriceTag());
  }

  selectedPriceTagIndex = 0;

  renderPriceTagList();
  loadSelectedPriceTagEditor();
  renderPriceTagPreview();
}

function createBlankPriceTag() {
  return {
    itemNo: "",
    productName: "",
    productType: "",
    productSize: "",
    price: 0,
    imageUrl: "",
    imageSource: "url",
    productUrl: "",
    qrDataUrl: "",
    presetImageUrl: storeContext?.store.logoUrl || "",
    slogan: "",
    sloganBg: "#ffffff",
    sloganColor: "#000000",
    objectPositionX: 50,
    objectPositionY: 50,
    objectZoom: 100,
    nameFont: 60,
    typeFont: 35,
    sizeFont: 26,
    priceFont: 125,
    itemNoFont: 16,
    sloganFont: 24,

    nameFontFamily: "Montserrat",
    nameBold: true,
    nameItalic: false,
    nameUnderline: false,

    typeFontFamily: "Montserrat",
    typeBold: true,
    typeItalic: false,
    typeUnderline: false,

    sizeFontFamily: "Montserrat",
    sizeBold: true,
    sizeItalic: false,
    sizeUnderline: false,

    priceFontFamily: "Anton",
    priceBold: false,
    priceItalic: false,
    priceUnderline: false,

    sloganFontFamily: "Montserrat",
    sloganBold: true,
    sloganItalic: false,
    sloganUnderline: false
  };
}

function generateVisualPriceTags() {
  const count = Number(document.getElementById("priceTagCount").value || 1);

  priceTags = [];

  for (let i = 0; i < count; i++) {
    priceTags.push(createBlankPriceTag());
  }

  renderPriceTagProductSelectors();
  renderPriceTagPreview();
  closePriceElementEditor();
}

function renderPriceTagProductSelectors() {
  const container = document.getElementById("priceTagProductSelectors");
  container.innerHTML = "";

  priceTags.forEach((tag, index) => {
    const div = document.createElement("div");
    div.className = "price-product-selector";

    div.innerHTML = `
      <label>Tag ${index + 1} Product</label>
      <div class="price-tag-search-wrap">
        <input 
          value="${tag.searchDisplay || ""}"
          placeholder="Search inventory..."
          oninput="showVisualPriceTagSuggestions(${index}, this.value)"
          autocomplete="off"
        />
        <div id="visualPriceTagSuggestions-${index}" class="price-tag-suggestions"></div>
      </div>
    `;

    container.appendChild(div);
  });
}

function showVisualPriceTagSuggestions(index, query) {
  const box = document.getElementById(`visualPriceTagSuggestions-${index}`);
  box.innerHTML = "";

  const search = String(query || "").toLowerCase().trim();

  priceTags[index].productName = query;
  renderPriceTagPreview();

  if (!search) {
    box.style.display = "none";
    return;
  }

  const matches = inventory.filter(item =>
    String(item.itemNo || "").toLowerCase().includes(search) ||
    String(item.description || "").toLowerCase().includes(search)
  ).slice(0, 20);

  if (!matches.length) {
    box.style.display = "none";
    return;
  }

  matches.forEach(item => {
    const div = document.createElement("div");
    div.className = "price-tag-suggestion-item";
    div.textContent = `${item.itemNo} - ${item.description}`;
    div.onmousedown = e => {
      e.preventDefault();
      selectVisualPriceTagProduct(index, item);
    };
    box.appendChild(div);
  });

  box.style.display = "block";
}

function selectVisualPriceTagProduct(index, item) {
  const tag = priceTags[index];

  // KEEP SEARCH BOX LABEL
  tag.searchDisplay = item.description || "";

  // BASIC INVENTORY INFO
  tag.itemNo = item.itemNo || "";
  tag.price = Number(item.basePrice || 0);

  // DEFAULT PRODUCT NAME FROM INVENTORY
  tag.productName = item.description || "";

  // AUTO LOAD SAVED SETTINGS
  const saved = priceTagSettings[tag.itemNo];

  if (saved) {

    // IMPORTANT:
    // DO NOT overwrite searchDisplay
    // DO NOT overwrite selected dropdown text

    tag.imageUrl = saved.imageUrl || "";
    tag.objectPositionX = saved.objectPositionX || 50;
    tag.objectPositionY = saved.objectPositionY || 50;
    tag.objectZoom = saved.objectZoom || 100;

    tag.productName = saved.productName || tag.productName;
    tag.productType = saved.productType || "";
    tag.productSize = saved.productSize || "";
    tag.productUrl = saved.productUrl || "";

    tag.nameFont = saved.nameFont || 48;
    tag.typeFont = saved.typeFont || 28;
    tag.sizeFont = saved.sizeFont || 22;
    tag.priceFont = saved.priceFont || 112;
    tag.itemNoFont = saved.itemNoFont || 16;
    tag.sloganFont = saved.sloganFont || 24;

    tag.slogan = saved.slogan || "";
    tag.sloganBg = saved.sloganBg || "#ffffff";
    tag.sloganColor = saved.sloganColor || "#000000";

    generatePriceTagQR(index);
  }

  const box = document.getElementById(`visualPriceTagSuggestions-${index}`);
  if (box) {
    box.style.display = "none";
  }

  renderPriceTagProductSelectors();
  renderPriceTagPreview();
}


function renderPriceTagList() {
  const list = document.getElementById("priceTagList");
  list.innerHTML = "";

  priceTags.forEach((tag, index) => {
    const btn = document.createElement("button");
    btn.textContent = `Tag ${index + 1}`;
    btn.className = index === selectedPriceTagIndex ? "active" : "";
    btn.onclick = () => {
      selectedPriceTagIndex = index;
      renderPriceTagList();
      loadSelectedPriceTagEditor();
    };
    list.appendChild(btn);
  });
}

function loadSelectedPriceTagEditor() {
  if (!priceTags.length) return;

  const tag = priceTags[selectedPriceTagIndex];

  document.getElementById("selectedPriceTagTitle").textContent = `Editing Tag ${selectedPriceTagIndex + 1}`;

  document.getElementById("priceTagSearchInput").value = tag.productName || "";
  document.getElementById("priceTagItemNo").value = tag.itemNo || "";
  document.getElementById("priceTagProductName").value = tag.productName || "";
  document.getElementById("priceTagProductType").value = tag.productType || "";
  document.getElementById("priceTagProductSize").value = tag.productSize || "";
  document.getElementById("priceTagPrice").value = Number(tag.price || 0).toFixed(2);
  document.getElementById("priceTagImageUrl").value = tag.imageUrl || "";
  document.getElementById("priceTagProductUrl").value = tag.productUrl || "";
  document.getElementById("priceTagSlogan").value = tag.slogan || "";
  document.getElementById("priceTagSloganBg").value = tag.sloganBg || "#ffffff";
  document.getElementById("priceTagSloganColor").value = tag.sloganColor || "#000000";

  document.getElementById("priceTagNameFont").value = tag.nameFont;
  document.getElementById("priceTagTypeFont").value = tag.typeFont;
  document.getElementById("priceTagSizeFont").value = tag.sizeFont;
  document.getElementById("priceTagPriceFont").value = tag.priceFont;
  document.getElementById("priceTagItemNoFont").value = tag.itemNoFont;
  document.getElementById("priceTagSloganFont").value = tag.sloganFont;

  document.getElementById("priceTagObjectZoom").value = tag.objectZoom || 100;
  document.getElementById("priceTagObjectPositionX").value = tag.objectPositionX || 50;
  document.getElementById("priceTagObjectPositionY").value = tag.objectPositionY || 50;
}

async function updateSelectedPriceTag(field, value) {
  if (!priceTags.length) return;

  const numericFields = [
    "price",
    "nameFont",
    "typeFont",
    "sizeFont",
    "priceFont",
    "itemNoFont",
    "sloganFont",
    "objectZoom",
    "objectPositionX",
    "objectPositionY"
  ];

  priceTags[selectedPriceTagIndex][field] = numericFields.includes(field)
    ? Number(value || 0)
    : value;

  if (field === "imageUrl") {
    priceTags[selectedPriceTagIndex].imageSource = "url";
  }
  
  if (field === "productUrl") {
    await generatePriceTagQR(selectedPriceTagIndex);
  }

  renderPriceTagPreview();
}

function generatePriceTagQR(index) {
  const tag = priceTags[index];

  if (!tag.productUrl || !tag.productUrl.trim()) {
    tag.qrDataUrl = "";
    return;
  }

  tag.qrDataUrl =
    "https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=" +
    encodeURIComponent(tag.productUrl.trim());
}

function closePriceElementEditor() {
  document.getElementById("priceElementEditor").style.display = "none";
}
  
function showSelectedPriceTagSuggestions(query) {
  if (!priceTags.length) return;

  priceTags[selectedPriceTagIndex].productName = query;
  document.getElementById("priceTagProductName").value = query;

  const box = document.getElementById("selectedPriceTagSuggestions");
  box.innerHTML = "";

  const search = String(query || "").toLowerCase().trim();

  if (!search) {
    box.style.display = "none";
    renderPriceTagPreview();
    return;
  }

  const matches = inventory.filter(item =>
    String(item.itemNo || "").toLowerCase().includes(search) ||
    String(item.description || "").toLowerCase().includes(search)
  ).slice(0, 20);

  if (!matches.length) {
    box.style.display = "none";
    return;
  }

  matches.forEach(item => {
    const div = document.createElement("div");
    div.className = "price-tag-suggestion-item";
    div.textContent = `${item.itemNo} - ${item.description}`;
    div.onmousedown = e => {
      e.preventDefault();
      selectPriceTagProduct(item);
    };
    box.appendChild(div);
  });

  box.style.display = "block";
}
  

function renderPriceTagEditors() {
  const container = document.getElementById("priceTagEditors");
  container.innerHTML = "";

  priceTags.forEach((tag, index) => {
    const div = document.createElement("div");
    div.className = "price-tag-editor";

    div.innerHTML = `
      <h3>Price Tag ${index + 1}</h3>

      <label>Search Product</label>
      <div class="price-tag-search-wrap">
        <input 
          value="${tag.productName || ""}"
          placeholder="Search by description or item no..."
          oninput="showPriceTagSuggestions(${index}, this.value)"
          autocomplete="off"
        />
        <div id="priceTagSuggestions-${index}" class="price-tag-suggestions"></div>
      </div>

      <label>Item No.</label>
      <input class="readonly-field" value="${tag.itemNo || ""}" readonly />

      <label>Product Name</label>
      <input value="${tag.productName || ""}" oninput="updatePriceTag(${index}, 'productName', this.value)" />

      <label>Product Type</label>
      <input value="${tag.productType || ""}" oninput="updatePriceTag(${index}, 'productType', this.value)" />

      <label>Product Size</label>
      <input value="${tag.productSize || ""}" oninput="updatePriceTag(${index}, 'productSize', this.value)" />

      <label>Price</label>
      <input type="number" step="0.01" value="${tag.price || 0}" oninput="updatePriceTag(${index}, 'price', this.value)" />

      <label>Image URL</label>
      <input value="${tag.imageUrl || ""}" oninput="updatePriceTag(${index}, 'imageUrl', this.value)" />

      <label>Product Website URL</label>
      <input value="${tag.productUrl || ""}" oninput="updatePriceTag(${index}, 'productUrl', this.value)" />

      <label>Optional Slogan</label>
      <input value="${tag.slogan || ""}" oninput="updatePriceTag(${index}, 'slogan', this.value)" />

      <div class="row">
        <div>
          <label>Slogan Background</label>
          <input type="color" value="${tag.sloganBg}" oninput="updatePriceTag(${index}, 'sloganBg', this.value)" />
        </div>

        <div>
          <label>Slogan Text Color</label>
          <input type="color" value="${tag.sloganColor}" oninput="updatePriceTag(${index}, 'sloganColor', this.value)" />
        </div>
      </div>

      <h4>Font Sizes</h4>
      
      <div class="row">
        <div>
          <label>Product Name Font</label>
          <input type="number" value="${tag.nameFont}" oninput="updatePriceTag(${index}, 'nameFont', this.value)" />
        </div>
      
        <div>
          <label>Product Type Font</label>
          <input type="number" value="${tag.typeFont}" oninput="updatePriceTag(${index}, 'typeFont', this.value)" />
        </div>
      </div>
      
      <div class="row">
        <div>
          <label>Product Size Font</label>
          <input type="number" value="${tag.sizeFont}" oninput="updatePriceTag(${index}, 'sizeFont', this.value)" />
        </div>
      
        <div>
          <label>Price Font</label>
          <input type="number" value="${tag.priceFont}" oninput="updatePriceTag(${index}, 'priceFont', this.value)" />
        </div>
      </div>
      
      <div class="row">
        <div>
          <label>Item No. Font</label>
          <input type="number" value="${tag.itemNoFont}" oninput="updatePriceTag(${index}, 'itemNoFont', this.value)" />
        </div>
      
        <div>
          <label>Slogan Font</label>
          <input type="number" value="${tag.sloganFont}" oninput="updatePriceTag(${index}, 'sloganFont', this.value)" />
        </div>
      </div>
    `;

    container.appendChild(div);
  });
}

function showPriceTagSuggestions(index, query) {
  priceTags[index].productName = query;

  const box = document.getElementById(`priceTagSuggestions-${index}`);
  box.innerHTML = "";

  const search = String(query || "").toLowerCase().trim();

  if (!search) {
    box.style.display = "none";
    renderPriceTagPreview();
    return;
  }

  const matches = inventory.filter(item =>
    String(item.itemNo || "").toLowerCase().includes(search) ||
    String(item.description || "").toLowerCase().includes(search)
  ).slice(0, 20);

  if (!matches.length) {
    box.style.display = "none";
    return;
  }

  matches.forEach(item => {
    const div = document.createElement("div");
    div.className = "price-tag-suggestion-item";
    div.textContent = `${item.itemNo} - ${item.description}`;
    div.onmousedown = e => {
      e.preventDefault();
      selectPriceTagProduct(index, item);
    };
    box.appendChild(div);
  });

  box.style.display = "block";
}

function selectPriceTagProduct(item) {
  const tag = priceTags[selectedPriceTagIndex];

  tag.itemNo = item.itemNo || "";
  tag.productName = item.description || "";
  tag.price = Number(item.basePrice || 0);

  document.getElementById("selectedPriceTagSuggestions").style.display = "none";

  loadSelectedPriceTagEditor();
  renderPriceTagPreview();
}

function uploadPriceTagImage(file) {
  if (!file || !priceTags.length) return;

  const reader = new FileReader();

  reader.onload = function(e) {
    const tag = priceTags[selectedPriceTagIndex];

    tag.imageUrl = e.target.result;
    tag.imageSource = "upload";

    document.getElementById("priceTagImageUrl").value = "";
    renderPriceTagPreview();
  };

  reader.readAsDataURL(file);
}

function updatePriceTag(index, field, value) {
  const numericFields = [
    "price",
    "nameFont",
    "typeFont",
    "sizeFont",
    "priceFont",
    "itemNoFont",
    "sloganFont"
  ];

  if (numericFields.includes(field)) {
    priceTags[index][field] = Number(value || 0);
  } else {
    priceTags[index][field] = value;
  }

  renderPriceTagPreview();
}

function updateProductUrlForSelectedTag(value) {
  if (!priceTags.length) return;

  priceTags[selectedPriceTagIndex].productUrl = value;
  generatePriceTagQR(selectedPriceTagIndex);
  renderPriceTagPreview();
}

async function loadPriceTagSettings() {
  try {
    const response = await storeFetch(`${SCRIPT_URL}?action=getPriceTagSettings`);
    const result = await response.json();

    if (result.success) {
      priceTagSettings = result.settings || {};
    }
  } catch {
    console.warn("Could not load price tag settings.");
  }
}

function buildPriceTagFontMenu(selectedFont, familyField) {
  const selected = selectedFont || "Montserrat";
  const favorites = favoritePriceTagFonts.filter(font => PRICE_TAG_FONTS.includes(font));

  const buildOption = font => `
    <button
      type="button"
      class="price-font-option ${font === selected ? "selected" : ""}"
      style="font-family:${getPriceTagFontStack(font)};"
      onclick="selectPriceTagFont(event, '${familyField}', '${font}')"
    >
      <span>${font}</span>
      ${font === selected ? '<span class="price-font-option-check">✓</span>' : ''}
    </button>
  `;

  let html = "";

  if (favorites.length) {
    html += `<div class="price-font-menu-heading">★ Favorites</div>`;
    html += favorites.map(buildOption).join("");
  }

  Object.entries(PRICE_TAG_FONT_GROUPS).forEach(([groupName, fonts]) => {
    const visibleFonts = fonts.filter(font => !favorites.includes(font));
    if (!visibleFonts.length) return;

    html += `<div class="price-font-menu-heading">${groupName}</div>`;
    html += visibleFonts.map(buildOption).join("");
  });

  return html;
}

function togglePriceTagFontMenu(event, button) {
  event.preventDefault();
  event.stopPropagation();

  const picker = button.closest(".price-font-picker");
  if (!picker) return;

  const shouldOpen = !picker.classList.contains("open");

  document.querySelectorAll(".price-font-picker.open").forEach(otherPicker => {
    otherPicker.classList.remove("open");
  });

  if (shouldOpen) {
    picker.classList.add("open");
  }
}

function selectPriceTagFont(event, familyField, fontName) {
  event.preventDefault();
  event.stopPropagation();

  updateVisualTag(familyField, fontName);
  renderFloatingPriceEditorContent(selectedPriceTagIndex, selectedPriceElement);
}

function closeAllPriceTagFontMenus() {
  document.querySelectorAll(".price-font-picker.open").forEach(picker => {
    picker.classList.remove("open");
  });
}

document.addEventListener("click", closeAllPriceTagFontMenus);

function isFavoritePriceTagFont(fontName) {
  return favoritePriceTagFonts.includes(fontName);
}

async function loadFavoritePriceTagFonts() {
  if (!currentUser || !currentUser.username) {
    favoritePriceTagFonts = [];
    return;
  }

  try {
    const response = await storeFetch(
      `${SCRIPT_URL}?action=getFavoriteFonts&username=${encodeURIComponent(currentUser.username)}`
    );
    const result = await response.json();
    favoritePriceTagFonts = result.success && Array.isArray(result.favoriteFonts)
      ? result.favoriteFonts
      : [];
  } catch (error) {
    console.warn("Could not load favorite price tag fonts.", error);
    favoritePriceTagFonts = [];
  }
}

async function toggleFavoritePriceTagFont(fontName) {
  if (!fontName || !currentUser || !currentUser.username) return;

  if (favoritePriceTagFonts.includes(fontName)) {
    favoritePriceTagFonts = favoritePriceTagFonts.filter(font => font !== fontName);
  } else {
    favoritePriceTagFonts.push(fontName);
  }

  try {
    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "saveFavoriteFonts",
        username: currentUser.username,
        favoriteFonts: favoritePriceTagFonts
      })
    });
    const result = await response.json();
    if (!result.success) console.warn(result.message);
  } catch (error) {
    console.warn("Could not save favorite fonts.", error);
  }

  renderFloatingPriceEditorContent(selectedPriceTagIndex, selectedPriceElement);
}

function toggleVisualTagBoolean(field) {
  const tag = priceTags[selectedPriceTagIndex];
  if (!tag) return;
  tag[field] = !Boolean(tag[field]);
  renderPriceTagPreview();
  renderFloatingPriceEditorContent(selectedPriceTagIndex, selectedPriceElement);
}

function getTypographyConfig(element) {
  const configs = {
    name: {
      label: "Product Name", textField: "productName", sizeField: "nameFont",
      familyField: "nameFontFamily", boldField: "nameBold",
      italicField: "nameItalic", underlineField: "nameUnderline"
    },
    type: {
      label: "Product Type", textField: "productType", sizeField: "typeFont",
      familyField: "typeFontFamily", boldField: "typeBold",
      italicField: "typeItalic", underlineField: "typeUnderline"
    },
    size: {
      label: "Product Size", textField: "productSize", sizeField: "sizeFont",
      familyField: "sizeFontFamily", boldField: "sizeBold",
      italicField: "sizeItalic", underlineField: "sizeUnderline"
    },
    price: {
      label: "Price", textField: "price", sizeField: "priceFont",
      familyField: "priceFontFamily", boldField: "priceBold",
      italicField: "priceItalic", underlineField: "priceUnderline", inputType: "number"
    },
    slogan: {
      label: "Slogan", textField: "slogan", sizeField: "sloganFont",
      familyField: "sloganFontFamily", boldField: "sloganBold",
      italicField: "sloganItalic", underlineField: "sloganUnderline"
    }
  };
  return configs[element] || null;
}

function buildTypographyEditor(element, tag) {
  const config = getTypographyConfig(element);
  if (!config) return "";

  const defaultFont = element === "price" ? "Anton" : "Montserrat";
  const font = tag[config.familyField] || defaultFont;
  const isFavorite = isFavoritePriceTagFont(font);
  const value = tag[config.textField] ?? "";
  const inputType = config.inputType || "text";
  const step = element === "price" ? `step="0.01"` : "";

  return `
    <label>${config.label}</label>
    <input type="${inputType}" ${step} value="${value}"
           oninput="updateVisualTag('${config.textField}', this.value)">

    <label>Font</label>
    <div class="price-font-row">
      <div class="price-font-picker">
        <button
          type="button"
          class="price-font-picker-button"
          onclick="togglePriceTagFontMenu(event, this)"
        >
          <span>${font}</span>
          <span class="price-font-picker-arrow">▼</span>
        </button>

        <div class="price-font-menu" onclick="event.stopPropagation()">
          ${buildPriceTagFontMenu(font, config.familyField)}
        </div>
      </div>

      <button type="button"
              class="price-font-favorite ${isFavorite ? "active" : ""}"
              title="${isFavorite ? "Remove from favorites" : "Add to favorites"}"
              onclick="toggleFavoritePriceTagFont('${font}')">
        ${isFavorite ? "★" : "☆"}
      </button>
    </div>

    <label>Formatting</label>
    <div class="price-format-toolbar">
      <button type="button" class="price-format-btn ${tag[config.boldField] ? "active" : ""}"
              onclick="toggleVisualTagBoolean('${config.boldField}')" title="Bold"><strong>B</strong></button>
      <button type="button" class="price-format-btn italic-btn ${tag[config.italicField] ? "active" : ""}"
              onclick="toggleVisualTagBoolean('${config.italicField}')" title="Italic">I</button>
      <button type="button" class="price-format-btn underline-btn ${tag[config.underlineField] ? "active" : ""}"
              onclick="toggleVisualTagBoolean('${config.underlineField}')" title="Underline">U</button>
    </div>

    <label>Font Size</label>
    <input type="number" min="1" value="${tag[config.sizeField]}"
           oninput="updateVisualTag('${config.sizeField}', this.value)">
  `;
}

async function saveSelectedPriceTagSettings() {
  const btn = document.getElementById("saveTagSettingsBtn");
  const spinner = document.getElementById("saveTagSettingsSpinner");
  
  btn.disabled = true;
  spinner.style.display = "inline-block";
  
  if (!priceTags.length) return;

  const tag = priceTags[selectedPriceTagIndex];

  if (!tag.itemNo) {
    alert("Please select a product before saving tag settings.");
    return;
  }

  try {
    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "savePriceTagSettings",
        settings: {
          itemNo: tag.itemNo,
          imageUrl: tag.imageSource === "upload" ? "" : tag.imageUrl,
          objectPositionX: tag.objectPositionX || 50,
          objectPositionY: tag.objectPositionY || 50,
          objectZoom: tag.objectZoom || 100,
          productName: tag.productName,
          productType: tag.productType,
          productSize: tag.productSize,
          productUrl: tag.productUrl,
          nameFont: tag.nameFont,
          typeFont: tag.typeFont,
          sizeFont: tag.sizeFont,
          priceFont: tag.priceFont,
          itemNoFont: tag.itemNoFont,
          sloganFont: tag.sloganFont,

          nameFontFamily: tag.nameFontFamily,
          nameBold: tag.nameBold,
          nameItalic: tag.nameItalic,
          nameUnderline: tag.nameUnderline,

          typeFontFamily: tag.typeFontFamily,
          typeBold: tag.typeBold,
          typeItalic: tag.typeItalic,
          typeUnderline: tag.typeUnderline,

          sizeFontFamily: tag.sizeFontFamily,
          sizeBold: tag.sizeBold,
          sizeItalic: tag.sizeItalic,
          sizeUnderline: tag.sizeUnderline,

          priceFontFamily: tag.priceFontFamily,
          priceBold: tag.priceBold,
          priceItalic: tag.priceItalic,
          priceUnderline: tag.priceUnderline,

          sloganFontFamily: tag.sloganFontFamily,
          sloganBold: tag.sloganBold,
          sloganItalic: tag.sloganItalic,
          sloganUnderline: tag.sloganUnderline
        }
      })
    });

    const result = await response.json();

    if (result.success) {
      alert(result.message);
      await loadPriceTagSettings();
    } else {
      alert(result.message);
    }
  } catch {
    alert("Could not save price tag settings.");
  }
  finally {
    btn.disabled = false;
    spinner.style.display = "none";
  }
}

function loadSavedPriceTagSettings() {
  if (!priceTags.length) return;

  const tag = priceTags[selectedPriceTagIndex];

  if (!tag.itemNo) {
    alert("Please select a product first.");
    return;
  }

  const saved = priceTagSettings[tag.itemNo];

  if (!saved) {
    alert("No saved settings found for this item.");
    return;
  }

  tag.imageUrl = saved.imageUrl || "";
  tag.objectPositionX = saved.objectPositionX || 50;
  tag.objectPositionY = saved.objectPositionY || 50;
  tag.objectZoom = saved.objectZoom || 100;

  tag.productName = saved.productName || tag.productName;
  tag.productType = saved.productType || "";
  tag.productSize = saved.productSize || "";
  tag.productUrl = saved.productUrl || "";

  tag.nameFont = saved.nameFont || 28;
  tag.typeFont = saved.typeFont || 18;
  tag.sizeFont = saved.sizeFont || 18;
  tag.priceFont = saved.priceFont || 48;
  tag.itemNoFont = saved.itemNoFont || 14;
  tag.sloganFont = saved.sloganFont || 18;

  tag.nameFontFamily = saved.nameFontFamily || "Montserrat";
  tag.nameBold = saved.nameBold !== undefined ? saved.nameBold : true;
  tag.nameItalic = saved.nameItalic !== undefined ? saved.nameItalic : false;
  tag.nameUnderline = saved.nameUnderline !== undefined ? saved.nameUnderline : false;

  tag.typeFontFamily = saved.typeFontFamily || "Montserrat";
  tag.typeBold = saved.typeBold !== undefined ? saved.typeBold : true;
  tag.typeItalic = saved.typeItalic !== undefined ? saved.typeItalic : false;
  tag.typeUnderline = saved.typeUnderline !== undefined ? saved.typeUnderline : false;

  tag.sizeFontFamily = saved.sizeFontFamily || "Montserrat";
  tag.sizeBold = saved.sizeBold !== undefined ? saved.sizeBold : true;
  tag.sizeItalic = saved.sizeItalic !== undefined ? saved.sizeItalic : false;
  tag.sizeUnderline = saved.sizeUnderline !== undefined ? saved.sizeUnderline : false;

  tag.priceFontFamily = saved.priceFontFamily || "Anton";
  tag.priceBold = saved.priceBold !== undefined ? saved.priceBold : false;
  tag.priceItalic = saved.priceItalic !== undefined ? saved.priceItalic : false;
  tag.priceUnderline = saved.priceUnderline !== undefined ? saved.priceUnderline : false;

  tag.sloganFontFamily = saved.sloganFontFamily || "Montserrat";
  tag.sloganBold = saved.sloganBold !== undefined ? saved.sloganBold : true;
  tag.sloganItalic = saved.sloganItalic !== undefined ? saved.sloganItalic : false;
  tag.sloganUnderline = saved.sloganUnderline !== undefined ? saved.sloganUnderline : false;

  generatePriceTagQR(selectedPriceTagIndex);

  loadSelectedPriceTagEditor();
  renderPriceTagPreview();

  alert("Saved settings loaded successfully.");
}
  
function getPriceTagTypographyStyle(tag, element) {
  const config = getTypographyConfig(element);
  if (!config) return "";

  const defaultFont = element === "price" ? "Anton" : "Montserrat";
  const font = tag[config.familyField] || defaultFont;

  return `
    font-size:${Number(tag[config.sizeField] || 0)}px;
    font-family:${getPriceTagFontStack(font)};
    font-weight:${tag[config.boldField] ? "700" : "400"};
    font-style:${tag[config.italicField] ? "italic" : "normal"};
    text-decoration:${tag[config.underlineField] ? "underline" : "none"};
  `;
}

function renderPriceTagPreview() {
  const preview = document.getElementById("priceTagPreview");
  preview.innerHTML = "";

  if (!priceTags.length) {
    preview.innerHTML = `<p class="muted">Select how many tags to create.</p>`;
    return;
  }

  priceTags.forEach((tag, index) => {
    const card = document.createElement("div");
    card.className = "price-preview-card";

    card.innerHTML = `
      <div class="price-preview-image price-clickable" onclick="openFloatingEditor(${index}, 'image', event)">
        ${
          tag.imageUrl
            ? `<img 
                src="${tag.imageUrl}" 
                alt="Bottle Image"
                style="
                  transform:
                    translate(
                      calc(-50% + ${(Number(tag.objectPositionX || 50) - 50) * 2}px),
                      calc(-50% + ${(Number(tag.objectPositionY || 50) - 50) * 2}px)
                    )
                    scale(${Number(tag.objectZoom || 100) / 100});
                "
              >`
            : `<span class="muted" style="position:absolute; top:50%; left:50%; transform:translate(-50%, -50%);">
                Bottle Image
              </span>`
        }
      </div>

      <div class="price-preview-info">
        <div class="price-preview-name price-clickable" onclick="openFloatingEditor(${index}, 'name', event)" style="${getPriceTagTypographyStyle(tag, "name")}">
          ${tag.productName || "Product Name"}
        </div>

        <div class="price-preview-type price-clickable" onclick="openFloatingEditor(${index}, 'type', event)" style="${getPriceTagTypographyStyle(tag, "type")}">
          ${tag.productType || "Product Type"}
        </div>

        <div class="price-preview-size price-clickable" onclick="openFloatingEditor(${index}, 'size', event)" style="${getPriceTagTypographyStyle(tag, "size")}">
          ${tag.productSize || "Product Size"}
        </div>

        <div class="price-preview-price price-clickable" onclick="openFloatingEditor(${index}, 'price', event)" style="${getPriceTagTypographyStyle(tag, "price")}">
          $${Number(tag.price || 0).toFixed(2)}
        </div>

        ${
          tag.qrDataUrl
            ? `<img class="price-preview-qr price-clickable" onclick="openFloatingEditor(${index}, 'qr', event)" src="${tag.qrDataUrl}">`
            : `<div class="price-preview-qr price-clickable" onclick="openFloatingEditor(${index}, 'qr', event)">QR<br>Code</div>`
        }

        ${
          tag.presetImageUrl
            ? `<img 
                class="price-preview-preset-image ${tag.slogan ? '' : 'no-slogan'}" //class="price-preview-preset-image price-clickable" 
                onclick="openFloatingEditor(${index}, 'presetImage', event)"
                src="${tag.presetImageUrl}" 
                alt="Preset Image"
              >`
            : ""
        }
          
        ${
          tag.slogan
            ? `<div class="price-preview-slogan price-clickable"
                  onclick="openFloatingEditor(${index}, 'slogan', event)"
                  style="
                    background:${tag.sloganBg};
                    color:${tag.sloganColor};
                    ${getPriceTagTypographyStyle(tag, "slogan")}
                  ">
                  ${tag.slogan}
               </div>`
            : `<div class="price-preview-slogan price-clickable" onclick="openFloatingEditor(${index}, 'slogan', event)" style="${getPriceTagTypographyStyle(tag, "slogan")}">
                Slogan
               </div>`
        }

        <div class="price-preview-itemno price-clickable" onclick="openFloatingEditor(${index}, 'itemNo', event)" style="font-size:${tag.itemNoFont}px;">
          ${tag.itemNo || ""}
        </div>
      </div>
    `;

    preview.appendChild(card);
  });
}

function openPriceElementEditor(index, element) {
  selectedPriceTagIndex = index;
  selectedPriceElement = element;

  const tag = priceTags[index];
  const editor = document.getElementById("priceElementEditor");
  const title = document.getElementById("priceElementEditorTitle");
  const body = document.getElementById("priceElementEditorBody");

  editor.style.display = "block";
  title.textContent = `Edit Tag ${index + 1}: ${element}`;

  if (element === "image") {
    body.innerHTML = `
      <div class="price-element-editor-grid">
        <div>
          <label>Image URL</label>
          <input value="${tag.imageUrl || ""}" oninput="updateVisualTag('imageUrl', this.value)" />
        </div>

        <div>
          <label>Upload Product Image</label>
          <input type="file" accept="image/*" onchange="uploadVisualPriceTagImage(this.files[0])" />
        </div>

        <div>
          <label>Image Zoom</label>
          <input type="range" min="50" max="200" value="${tag.objectZoom}" oninput="updateVisualTag('objectZoom', this.value)" />
        </div>

        <div>
          <label>Horizontal Position</label>
          <input type="range" min="0" max="100" value="${tag.objectPositionX}" oninput="updateVisualTag('objectPositionX', this.value)" />
        </div>

        <div>
          <label>Vertical Position</label>
          <input type="range" min="0" max="100" value="${tag.objectPositionY}" oninput="updateVisualTag('objectPositionY', this.value)" />
        </div>
      </div>
    `;
    return;
  }

  if (element === "qr") {
    body.innerHTML = `
      <label>Product Website URL</label>
      <input value="${tag.productUrl || ""}" oninput="updateVisualProductUrl(this.value)" />
    `;
    return;
  }

  if (element === "slogan") {
    body.innerHTML = `
      <div class="price-element-editor-grid">
        <div>
          <label>Slogan Text</label>
          <input value="${tag.slogan || ""}" oninput="updateVisualTag('slogan', this.value)" />
        </div>

        <div>
          <label>Slogan Font Size</label>
          <input type="number" value="${tag.sloganFont}" oninput="updateVisualTag('sloganFont', this.value)" />
        </div>

        <div>
          <label>Background Color</label>
          <input type="color" value="${tag.sloganBg}" oninput="updateVisualTag('sloganBg', this.value)" />
        </div>

        <div>
          <label>Text Color</label>
          <input type="color" value="${tag.sloganColor}" oninput="updateVisualTag('sloganColor', this.value)" />
        </div>
      </div>
    `;
    return;
  }

  const fieldMap = {
    name: ["productName", "nameFont", "Product Name"],
    type: ["productType", "typeFont", "Product Type"],
    size: ["productSize", "sizeFont", "Product Size"],
    price: ["price", "priceFont", "Price"],
    itemNo: ["itemNo", "itemNoFont", "Item No."]
  };

  const [textField, fontField, label] = fieldMap[element];

  body.innerHTML = `
    <div class="price-element-editor-grid">
      <div>
        <label>${label}</label>
        <input value="${tag[textField] || ""}" oninput="updateVisualTag('${textField}', this.value)" />
      </div>

      <div>
        <label>Font Size</label>
        <input type="number" value="${tag[fontField]}" oninput="updateVisualTag('${fontField}', this.value)" />
      </div>
    </div>
  `;
}

function updateVisualTag(field, value) {
  const numericFields = [
    "price",
    "nameFont",
    "typeFont",
    "sizeFont",
    "priceFont",
    "itemNoFont",
    "sloganFont",
    "objectZoom",
    "objectPositionX",
    "objectPositionY"
  ];

  priceTags[selectedPriceTagIndex][field] = numericFields.includes(field)
    ? Number(value || 0)
    : value;

  if (field === "imageUrl") {
    priceTags[selectedPriceTagIndex].imageSource = "url";
  }

  renderPriceTagPreview();
}

function updateVisualProductUrl(value) {
  const tag = priceTags[selectedPriceTagIndex];

  tag.productUrl = value;
  generatePriceTagQR(selectedPriceTagIndex);
  renderPriceTagPreview();
}

function uploadVisualPriceTagImage(file) {
  if (!file) return;

  const reader = new FileReader();

  reader.onload = function(e) {
    const tag = priceTags[selectedPriceTagIndex];
    tag.imageUrl = e.target.result;
    tag.imageSource = "upload";
    renderPriceTagPreview();
  };

  reader.readAsDataURL(file);
}

function openFloatingEditor(index, element, event) {
  selectedPriceTagIndex = index;
  selectedPriceElement = element;

  const panel = document.getElementById("floatingPriceEditor");
  panel.style.display = "block";

  if (event) {
    const clickedElement = event.currentTarget;
    const rect = clickedElement.getBoundingClientRect();

    const panelWidth = 320;
    const gap = 14;

    // Default:
    // place the top-left of the editor
    // just to the right of the field's top-right corner
    let left = rect.right + gap;
    let top = rect.top;

    // If there is not enough space on the right,
    // move the editor to the left side of the field
    if (left + panelWidth > window.innerWidth - 10) {
      left = rect.left - panelWidth - gap;
    }

    // Keep editor inside the left edge of the screen
    if (left < 10) {
      left = 10;
    }

    // Keep editor inside the top edge of the screen
    if (top < 10) {
      top = 10;
    }

    panel.style.left = left + "px";
    panel.style.top = top + "px";
  }

  renderFloatingPriceEditorContent(index, element);

  // After the editor content is rendered,
  // make sure the bottom of the panel is not cut off
  requestAnimationFrame(() => {
    const panelRect = panel.getBoundingClientRect();

    if (panelRect.bottom > window.innerHeight - 10) {
      const adjustedTop = Math.max(
        10,
        window.innerHeight - panelRect.height - 10
      );

      panel.style.top = adjustedTop + "px";
    }
  });
}

function renderFloatingPriceEditorContent(index, element) {
  const title = document.getElementById("floatingEditorTitle");
  const body = document.getElementById("floatingPriceEditorBody");
  const tag = priceTags[index];
  if (!tag) return;

  title.textContent = `Edit ${element}`;

  if (["name", "type", "size", "price"].includes(element)) {
    body.innerHTML = buildTypographyEditor(element, tag);
    return;
  }

  if (element === "itemNo") {
    body.innerHTML = `
      <label>Item No.</label>
      <input value="${tag.itemNo || ""}" oninput="updateVisualTag('itemNo', this.value)">

      <label>Font Size</label>
      <input type="number" value="${tag.itemNoFont}" oninput="updateVisualTag('itemNoFont', this.value)">
    `;
    return;
  }

  if (element === "slogan") {
    body.innerHTML = `
      ${buildTypographyEditor("slogan", tag)}

      <label>Background Color</label>
      <input type="color" value="${tag.sloganBg}" oninput="updateVisualTag('sloganBg', this.value)">

      <label>Text Color</label>
      <input type="color" value="${tag.sloganColor}" oninput="updateVisualTag('sloganColor', this.value)">
    `;
    return;
  }

  if (element === "qr") {
    body.innerHTML = `
      <label>Product Website URL</label>
      <input value="${tag.productUrl || ""}" oninput="updateVisualProductUrl(this.value)">
    `;
    return;
  }

  if (element === "image") {
    body.innerHTML = `
      <label>Image URL</label>
      <input value="${tag.imageUrl || ""}" oninput="updateVisualTag('imageUrl', this.value)">

      <label>Upload Image</label>
      <input type="file" accept="image/*" onchange="uploadVisualPriceTagImage(this.files[0])">

      <label>Zoom</label>
      <input type="range" min="50" max="200" value="${tag.objectZoom}" oninput="updateVisualTag('objectZoom', this.value)">

      <label>Horizontal Position</label>
      <input type="range" min="0" max="100" value="${tag.objectPositionX}" oninput="updateVisualTag('objectPositionX', this.value)">

      <label>Vertical Position</label>
      <input type="range" min="0" max="100" value="${tag.objectPositionY}" oninput="updateVisualTag('objectPositionY', this.value)">
    `;
  }
}

function closeFloatingPriceEditor() {
  document.getElementById("floatingPriceEditor").style.display = "none";
}
  
function printPriceTags() {
  if (!priceTags.length) {
    alert("Please generate at least one price tag.");
    return;
  }

  const printWindow = window.open("", "_blank");

  const html = `
    <html>
    <head>
      <title>Print Price Tags</title>

      <link rel="preconnect" href="https://fonts.googleapis.com">
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
      <link href="https://fonts.googleapis.com/css2?family=Abril+Fatface&family=Alfa+Slab+One&family=Anton&family=Archivo+Narrow:ital,wght@0,400;0,700;1,400;1,700&family=Arimo:ital,wght@0,400;0,700;1,400;1,700&family=Barlow+Condensed:ital,wght@0,400;0,700;1,400;1,700&family=Bebas+Neue&family=Cormorant+Garamond:ital,wght@0,400;0,700;1,400;1,700&family=Crimson+Pro:ital,wght@0,400;0,700;1,400;1,700&family=DM+Sans:ital,wght@0,400;0,700;1,400;1,700&family=Fjalla+One&family=Inter:ital,wght@0,400;0,700;1,400;1,700&family=Lato:ital,wght@0,400;0,700;1,400;1,700&family=League+Spartan:wght@400;700&family=Libre+Baskerville:ital,wght@0,400;0,700;1,400&family=Lora:ital,wght@0,400;0,700;1,400;1,700&family=Merriweather:ital,wght@0,400;0,700;1,400;1,700&family=Montserrat:ital,wght@0,400;0,700;1,400;1,700&family=Nunito:ital,wght@0,400;0,700;1,400;1,700&family=Open+Sans:ital,wght@0,400;0,700;1,400;1,700&family=Oswald:wght@400;700&family=Playfair+Display:ital,wght@0,400;0,700;1,400;1,700&family=Poppins:ital,wght@0,400;0,700;1,400;1,700&family=Raleway:ital,wght@0,400;0,700;1,400;1,700&family=Roboto:ital,wght@0,400;0,700;1,400;1,700&family=Roboto+Condensed:ital,wght@0,400;0,700;1,400;1,700&family=Work+Sans:ital,wght@0,400;0,700;1,400;1,700&display=swap" rel="stylesheet">

      <style>
        body {
          margin: 0;
          padding: 0;
          font-family: Arial, sans-serif;
        }

        .print-sheet {
          width: 14in;
          height: 8.5in;
          display: grid;
          grid-template-columns: repeat(2, 7in);
          grid-template-rows: repeat(2, 4.25in);
        }

        .price-preview-card {
          width: 7in;
          height: 4.25in;
          border: none;
          background: white;
          box-sizing: border-box;
          overflow: hidden;
          position: relative;
          display: grid;
          grid-template-columns: 2.1in 4.9in;
        }

        .price-preview-image {
          background: #f1f1f1;
          overflow: hidden;
          position: relative;
        }

        .price-preview-image img {
          position: absolute;
          left: 50%;
          top: 50%;
          max-width: 100%;
          max-height: 100%;
          object-fit: contain;
          transform-origin: center center;
        }

        .price-preview-info {
          position: relative;
          padding: 10px 14px;
          overflow: hidden;
        }

        .price-preview-name { 
          font-family: Arial, sans-serif; 
          font-weight: bold;
        },
        .price-preview-type { 
          font-family: Arial, sans-serif; 
          font-weight: 700;
        },
        .price-preview-size {
          font-family: Arial, sans-serif;
          text-align: left;
          line-height: 1.1;
          font-weight: 700;
          overflow-wrap: break-word;
        }

        .price-preview-price {
          font-family: Impact, Haettenschweiler, 'Arial Narrow Bold', sans-serif;
          margin-top: 18px;
          font-weight: bold;
        
          display: flex;
          align-items: center;
          justify-content: center;
          text-align: center;
        
          width: calc(100% - 0.55in);
          height: 1.25in;
          min-height: 1.25in;
        
          box-sizing: border-box;
          overflow: hidden;
        }

        .price-preview-qr {
          position: absolute;
          right: 14px;
          bottom: 38px;
          width: 0.65in;
          height: 0.65in;
        }

        .price-preview-preset-image {
          position: absolute;
          left: 14px;
        
          /* Lift logo higher when slogan exists */
          bottom: 72px;
        
          width: 0.62in;
          height: 0.48in;
          object-fit: contain;
        }
        
        .price-preview-preset-image.no-slogan {
          bottom: 16px;
          width: 1.15in;
          height: 0.82in;
        }

        .price-preview-slogan {
          position: absolute;
          left: 14px;
          right: 1.05in;
          bottom: 12px;
          padding: 4px 8px;
        
          display: flex;
          align-items: center;
          justify-content: center;
          text-align: center;
        
          box-sizing: border-box;
        
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
          color-adjust: exact !important;
        }

        .price-preview-itemno {
          font-family: Arial, sans-serif;
          position: absolute;
          bottom: 12px;
          right: 16px;
          font-style: italic;
          color: #333;
        }

        @page {
          size: legal landscape;
          margin: 0;
        }
      </style>
    </head>

    <body>
      <div class="print-sheet">
        ${generatePrintTagHTML()}
      </div>
    </body>
    </html>
  `;

  printWindow.document.write(html);
  printWindow.document.close();

  printWindow.onload = async function() {
    if (printWindow.document.fonts && printWindow.document.fonts.ready) {
      try {
        await printWindow.document.fonts.ready;
      } catch (error) {
        console.warn("Could not wait for print fonts.", error);
      }
    }

    printWindow.focus();
    printWindow.print();
  };
}

function generatePrintTagHTML() {
  let html = "";

  priceTags.forEach(tag => {
    html += `
      <div class="price-preview-card">
        <div class="price-preview-image">
          ${
            tag.imageUrl
              ? `<img 
                  src="${tag.imageUrl}" 
                  style="
                    transform:
                      translate(
                        calc(-50% + ${(Number(tag.objectPositionX || 50) - 50) * 2}px),
                        calc(-50% + ${(Number(tag.objectPositionY || 50) - 50) * 2}px)
                      )
                      scale(${Number(tag.objectZoom || 100) / 100});
                  "
                >`
              : ""
          }
        </div>

        <div class="price-preview-info">
          <div class="price-preview-name" style="${getPriceTagTypographyStyle(tag, "name")}">
            ${tag.productName || ""}
          </div>

          <div class="price-preview-type" style="${getPriceTagTypographyStyle(tag, "type")}">
            ${tag.productType || ""}
          </div>

          <div class="price-preview-size" style="${getPriceTagTypographyStyle(tag, "size")}">
            ${tag.productSize || ""}
          </div>

          <div class="price-preview-price" style="${getPriceTagTypographyStyle(tag, "price")}">
            $${Number(tag.price || 0).toFixed(2)}
          </div>

          ${
            tag.qrDataUrl
              ? `<img class="price-preview-qr" src="${tag.qrDataUrl}">`
              : ""
          }

          ${
            tag.presetImageUrl
              ? `<img 
                  class="price-preview-preset-image ${tag.slogan ? '' : 'no-slogan'}"
                  src="${tag.presetImageUrl}" 
                  alt="Preset Image"
                >`
              : ""
          }
  
          ${
            tag.slogan
              ? `<div
                    class="price-preview-slogan"
                    style="
                      background-color:${tag.sloganBg} !important;
                      color:${tag.sloganColor} !important;
          
                      box-shadow:
                        inset 0 0 0 1000px ${tag.sloganBg};
          
                      -webkit-print-color-adjust:exact !important;
                      print-color-adjust:exact !important;
                      color-adjust:exact !important;
          
                      ${getPriceTagTypographyStyle(tag, "slogan")}
                    "
                  >
                    ${tag.slogan}
                 </div>`
              : ""
          }

          <div class="price-preview-itemno"
               style="font-size:${tag.itemNoFont}px;">
            ${tag.itemNo || ""}
          </div>
        </div>
      </div>
    `;
  });

  return html;
}

function setupTastingMonthYear() {
  const monthSelect = document.getElementById("tastingMonth");
  const yearInput = document.getElementById("tastingYear");

  if (!monthSelect || !yearInput) return;

  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  monthSelect.innerHTML = "";

  months.forEach((month, index) => {
    const option = document.createElement("option");
    option.value = index;
    option.textContent = month;
    monthSelect.appendChild(option);
  });

  const today = new Date();
  monthSelect.value = today.getMonth();
  yearInput.value = today.getFullYear();
}

function parseTastingProducts(value) {
  const raw = String(value || "").trim();
  if (!raw) return [];

  if (raw.includes("||")) {
    return raw.split("||").map(item => item.trim()).filter(Boolean);
  }

  if (raw.includes("\n")) {
    return raw.split(/\r?\n/).map(item => item.trim()).filter(Boolean);
  }

  // Backward compatibility for older tastings that were saved as comma-separated text.
  if (raw.includes(",")) {
    return raw.split(",").map(item => item.trim()).filter(Boolean);
  }

  return [raw];
}

function getTastingProductLabel(item) {
  const itemNo = String(item?.itemNo || "").trim();
  const description = String(item?.description || "").trim();

  if (itemNo && description) return `${itemNo} - ${description}`;
  return description || itemNo;
}

function showTastingProductSuggestions(query = "") {
  const box = document.getElementById("tastingProductSuggestions");
  if (!box) return;

  const search = String(query || "").trim().toLowerCase();
  const selectedLabels = new Set(
    selectedTastingProducts.map(item => String(item.label || "").toLowerCase())
  );

  const matches = inventory
    .map((item, index) => ({ item, index, label: getTastingProductLabel(item) }))
    .filter(entry => {
      if (!entry.label || selectedLabels.has(entry.label.toLowerCase())) return false;
      if (!search) return true;

      const itemNo = String(entry.item.itemNo || "").toLowerCase();
      const description = String(entry.item.description || "").toLowerCase();
      return itemNo.includes(search) || description.includes(search);
    })
    .slice(0, 30);

  if (!matches.length) {
    box.innerHTML = `<div style="padding:10px 12px;color:#666;">No inventory matches found.</div>`;
    box.style.display = "block";
    return;
  }

  box.innerHTML = matches.map(entry => `
    <button
      type="button"
      class="tasting-product-suggestion"
      onclick="selectTastingProductByIndex(${entry.index})"
    >
      ${escapeHtml(entry.label)}
    </button>
  `).join("");

  box.style.display = "block";
}

function hideTastingProductSuggestions() {
  const box = document.getElementById("tastingProductSuggestions");
  if (box) box.style.display = "none";
}

function handleTastingProductSearchKeydown(event) {
  if (event.key === "Escape") {
    hideTastingProductSuggestions();
    event.currentTarget.blur();
  }
}

function selectTastingProductByIndex(index) {
  const item = inventory[index];
  if (!item) return;

  const label = getTastingProductLabel(item);
  if (!label) return;

  const exists = selectedTastingProducts.some(
    selected => String(selected.label || "").toLowerCase() === label.toLowerCase()
  );

  if (!exists) {
    selectedTastingProducts.push({
      itemNo: String(item.itemNo || "").trim(),
      description: String(item.description || "").trim(),
      label
    });
  }

  const search = document.getElementById("tastingProductSearch");
  if (search) {
    search.value = "";
    search.focus();
  }

  hideTastingProductSuggestions();
  renderSelectedTastingProducts();
}

function removeTastingProduct(index) {
  selectedTastingProducts.splice(index, 1);
  renderSelectedTastingProducts();
}

function renderSelectedTastingProducts() {
  const container = document.getElementById("tastingSelectedProducts");
  if (!container) return;

  if (!selectedTastingProducts.length) {
    container.innerHTML = "";
    return;
  }

  container.innerHTML = selectedTastingProducts.map((item, index) => `
    <div class="tasting-selected-product">
      <span>${escapeHtml(item.label || "")}</span>
      <button
        type="button"
        title="Remove product"
        aria-label="Remove ${escapeHtml(item.label || "product")}"
        onclick="removeTastingProduct(${index})"
      >×</button>
    </div>
  `).join("");
}

function clearTastingProductSelection() {
  selectedTastingProducts = [];

  const search = document.getElementById("tastingProductSearch");
  if (search) search.value = "";

  hideTastingProductSuggestions();
  renderSelectedTastingProducts();
}

function formatTastingProductsAsList(value, compact = false) {
  const products = parseTastingProducts(value);
  if (!products.length) return "";

  const className = compact
    ? "tasting-product-bullets compact"
    : "tasting-product-bullets";

  return `
    <ul class="${className}">
      ${products.map(product => `<li>${escapeHtml(product)}</li>`).join("")}
    </ul>
  `;
}

function getTastingProductsPlainText(value) {
  return parseTastingProducts(value).join(", ");
}

document.addEventListener("click", event => {
  const wrap = event.target.closest?.(".tasting-product-search-wrap");
  if (!wrap) hideTastingProductSuggestions();
});

function clearTastingImageField() {
  const input = document.getElementById("tastingImageUrl");
  if (input) input.value = "";
}

async function saveTasting() {
  const dateReserved = document.getElementById("tastingDate").value;
  const timeFrom = document.getElementById("tastingTimeFrom").value;
  const timeTo = document.getElementById("tastingTimeTo").value;
  const timeSlot = `${timeFrom} - ${timeTo}`;
  const products = selectedTastingProducts
    .map(item => item.label)
    .filter(Boolean)
    .join("||");
  const notes = document.getElementById("tastingNotes").value.trim();
  const imageInput = document.getElementById("tastingImageUrl");
  // The image field is optional. New bookings use a blank image URL; an edit
  // with the field hidden preserves the existing tasting image.
  const existingTasting = editingTastingRowNumber === null ? null : tastingsData.find(
    item => Number(item.rowNumber) === Number(editingTastingRowNumber)
  );
  const imageUrl = imageInput ? imageInput.value.trim() : String(existingTasting?.imageUrl || "");

  if (!dateReserved || !timeFrom || !timeTo || !products) {
    showMessage(
      "tastingMessage",
      "Date Reserved, Time Slot, and Product(s) are required.",
      "error"
    );
    return;
  }

  const isEditing = editingTastingRowNumber !== null;

  try {
    showMessage(
      "tastingMessage",
      isEditing ? "Updating tasting..." : "Booking tasting...",
      ""
    );

    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: isEditing ? "updateTasting" : "saveTasting",
        rowNumber: editingTastingRowNumber,
        dateReserved,
        timeSlot,
        imageUrl,
        products,
        notes,
        createdBy: currentUser.name || currentUser.username || ""
      })
    });

    const result = await response.json();

    if (result.success) {
      showMessage("tastingMessage", result.message, "success");

      editingTastingRowNumber = null;

      document.getElementById("tastingDate").value = "";
      document.getElementById("tastingTimeFrom").value = "";
      document.getElementById("tastingTimeTo").value = "";
      clearTastingProductSelection();
      document.getElementById("tastingNotes").value = "";
      clearTastingImageField();

      document.getElementById("tastingFormTitle").textContent = "Book Tasting";
      document.getElementById("saveTastingBtn").textContent = "Book Tasting";
      document.getElementById("cancelTastingEditBtn").style.display = "none";

      await loadTastings();
    } else {
      showMessage("tastingMessage", result.message, "error");
    }

  } catch {
    showMessage(
      "tastingMessage",
      isEditing ? "Could not update tasting." : "Could not book tasting.",
      "error"
    );
  }
}

function editTasting(rowNumber) {
  const tasting = tastingsData.find(
    item => Number(item.rowNumber) === Number(rowNumber)
  );

  if (!tasting) {
    showMessage("tastingMessage", "Could not find this tasting.", "error");
    return;
  }

  editingTastingRowNumber = Number(rowNumber);

  document.getElementById("tastingDate").value =
    normalizeDateKey(tasting.dateReserved);

  const timeParts = String(tasting.timeSlot || "").split(" - ");

  document.getElementById("tastingTimeFrom").value = timeParts[0] || "";
  document.getElementById("tastingTimeTo").value = timeParts[1] || "";

  selectedTastingProducts = parseTastingProducts(tasting.products).map(label => ({
    label
  }));
  renderSelectedTastingProducts();
  document.getElementById("tastingProductSearch").value = "";
  hideTastingProductSuggestions();
  document.getElementById("tastingNotes").value = tasting.notes || "";
  const imageInput = document.getElementById("tastingImageUrl");
  if (imageInput) imageInput.value = tasting.imageUrl || "";

  document.getElementById("tastingFormTitle").textContent = "Edit Tasting";
  document.getElementById("saveTastingBtn").textContent = "Save Changes";
  document.getElementById("cancelTastingEditBtn").style.display = "inline-block";

  showMessage("tastingMessage", "Editing selected tasting.", "");

  document.getElementById("tastingFormTitle").scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}

function cancelEditTasting() {
  editingTastingRowNumber = null;

  document.getElementById("tastingDate").value = "";
  document.getElementById("tastingTimeFrom").value = "";
  document.getElementById("tastingTimeTo").value = "";
  clearTastingProductSelection();
  document.getElementById("tastingNotes").value = "";
  clearTastingImageField();

  document.getElementById("tastingFormTitle").textContent = "Book Tasting";
  document.getElementById("saveTastingBtn").textContent = "Book Tasting";
  document.getElementById("cancelTastingEditBtn").style.display = "none";

  showMessage("tastingMessage", "", "");
}

async function loadTastings() {
  const btn = document.getElementById("refreshTastingsBtn");
  const spinner = document.getElementById("refreshTastingsSpinner");

  try {
    if (btn) btn.disabled = true;
    if (spinner) spinner.style.display = "inline-block";

    const response = await storeFetch(`${SCRIPT_URL}?action=getTastings`);
    const result = await response.json();

    if (result.success) {
      tastingsData = result.tastings || [];
      renderTastings();
    } else {
      showMessage("tastingMessage", result.message, "error");
    }

  } catch {
    showMessage("tastingMessage", "Could not load tastings.", "error");
  } finally {
    if (btn) btn.disabled = false;
    if (spinner) spinner.style.display = "none";
  }
}

function renderTastings() {
  if (tastingViewMode === "calendar") {
    renderTastingCalendar();
  } else {
    renderTastingList();
  }
}

function getFilteredTastingsForSelectedMonth() {
  const month = Number(document.getElementById("tastingMonth").value);
  const year = Number(document.getElementById("tastingYear").value);

  return tastingsData.filter(tasting => {
    const key = normalizeDateKey(tasting.dateReserved);
      if (!key) return false;
      
      const [y, m] = key.split("-").map(Number);
      return y === year && m - 1 === month;
  });
}

function renderTastingList() {
  const tbody = document.getElementById("tastingTableBody");
  if (!tbody) return;

  const filtered = getFilteredTastingsForSelectedMonth();

  tbody.innerHTML = "";

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="6">No tastings found for this month.</td></tr>`;
    return;
  }

  filtered
    .sort((a, b) => new Date(a.dateReserved) - new Date(b.dateReserved))
    .forEach(tasting => {
      const tr = document.createElement("tr");

      tr.innerHTML = `
        <td>${formatDateOnly(tasting.dateReserved)}</td>
        <td>${tasting.timeSlot || ""}</td>
        <td>${formatTastingProductsAsList(tasting.products)}</td>
        <td>${tasting.notes || ""}</td>
        <td>${tasting.createdBy || ""}</td>
        <td>
          <button class="secondary" onclick="editTasting(${tasting.rowNumber})">
            Edit
          </button>

          <button class="danger" onclick="deleteTasting(${tasting.rowNumber})">
            Delete
          </button>
        </td>
      `;

      tbody.appendChild(tr);
    });
}

function renderTastingCalendar() {
  const calendar = document.getElementById("tastingCalendar");
  if (!calendar) return;

  const month = Number(document.getElementById("tastingMonth").value);
  const year = Number(document.getElementById("tastingYear").value);

  const filtered = getFilteredTastingsForSelectedMonth();

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  const startDay = firstDay.getDay();
  const daysInMonth = lastDay.getDate();

  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  calendar.innerHTML = "";

  dayNames.forEach(day => {
    const div = document.createElement("div");
    div.className = "tasting-day-header";
    div.textContent = day;
    calendar.appendChild(div);
  });

  for (let i = 0; i < startDay; i++) {
    const blank = document.createElement("div");
    blank.className = "tasting-day";
    calendar.appendChild(blank);
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const cell = document.createElement("div");
    cell.className = "tasting-day";

    const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

    const events = filtered.filter(tasting => normalizeDateKey(tasting.dateReserved) === dateStr);

    cell.innerHTML = `<div class="tasting-day-number">${day}</div>`;

    events.forEach(event => {
      const eventDiv = document.createElement("div");
      eventDiv.className = "tasting-event";
      eventDiv.innerHTML = `
        <strong>${event.timeSlot || ""}</strong><br>
        ${formatTastingProductsAsList(event.products, true)}
      `;
      cell.appendChild(eventDiv);
    });

    calendar.appendChild(cell);
  }
}

function showTastingListView() {
  tastingViewMode = "list";
  document.getElementById("tastingListView").style.display = "block";
  document.getElementById("tastingCalendarView").style.display = "none";
  renderTastingList();
}

function showTastingCalendarView() {
  tastingViewMode = "calendar";
  document.getElementById("tastingListView").style.display = "none";
  document.getElementById("tastingCalendarView").style.display = "block";
  renderTastingCalendar();
}

function formatDateOnly(value) {
  if (!value) return "";

  let date;

  if (typeof value === "string" && value.includes("T")) {
    date = new Date(value);
  } else {
    date = new Date(value + "T00:00:00");
  }

  if (isNaN(date.getTime())) return value;

  return date.toLocaleDateString("en-US", {
    month: "numeric",
    day: "numeric",
    year: "numeric",
    weekday: "long"
  });
}

function populateTastingTimeDropdowns() {
  const from = document.getElementById("tastingTimeFrom");
  const to = document.getElementById("tastingTimeTo");

  if (!from || !to) return;

  const times = [];

  for (let hour = 8; hour <= 22; hour++) {
    for (let min of [0, 30]) {
      const date = new Date();
      date.setHours(hour, min, 0, 0);

      times.push(date.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true
      }));
    }
  }

  from.innerHTML = `<option value="">Select start time</option>`;
  to.innerHTML = `<option value="">Select end time</option>`;

  times.forEach(time => {
    from.innerHTML += `<option value="${time}">${time}</option>`;
    to.innerHTML += `<option value="${time}">${time}</option>`;
  });
}

function normalizeDateKey(value) {
  if (!value) return "";

  let date;

  if (typeof value === "string" && value.includes("T")) {
    date = new Date(value);
  } else {
    date = new Date(value + "T00:00:00");
  }

  if (isNaN(date.getTime())) return "";

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function buildGoogleCalendarLink(tasting) {
  const location = storeContext.store.address || "";
  const dateKey = normalizeDateKey(tasting.dateReserved);

  const [start, end] = String(tasting.timeSlot || "").split(" - ");

  const startDate = formatGoogleCalendarDate(dateKey, start);
  const endDate = formatGoogleCalendarDate(dateKey, end);

  const productTitle = getTastingProductsPlainText(tasting.products) || "Tasting";
  const title = `${productTitle} Tasting`;
  const details = tasting.notes || "";

  return "https://calendar.google.com/calendar/render?action=TEMPLATE" +
    `&text=${encodeURIComponent(title)}` +
    `&dates=${startDate}/${endDate}` +
    `&details=${encodeURIComponent(details)}` +
    `&location=${encodeURIComponent(location)}`;
}

function buildICSLink(tasting) {
  const location = storeContext.store.address || "";
  const dateKey = normalizeDateKey(tasting.dateReserved);
  const [start, end] = String(tasting.timeSlot || "").split(" - ");

  return SCRIPT_URL +
    `?action=downloadICS` +
    `&title=${encodeURIComponent((getTastingProductsPlainText(tasting.products) || "Tasting") + " Tasting")}` +
    `&date=${encodeURIComponent(dateKey)}` +
    `&start=${encodeURIComponent(start || "")}` +
    `&end=${encodeURIComponent(end || "")}` +
    `&details=${encodeURIComponent((tasting.notes || "") + "\\nLocation: " + location)}`;
}

function formatGoogleCalendarDate(dateKey, timeText) {
  const date = new Date(`${dateKey} ${timeText}`);

  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");

  return `${yyyy}${mm}${dd}T${hh}${min}00`;
}

function getMonthName(monthIndex) {
  return [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ][monthIndex];
}

function groupTastingsByDate(tastings) {
  const grouped = {};

  tastings.forEach(tasting => {
    const key = normalizeDateKey(tasting.dateReserved);
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(tasting);
  });

  return grouped;
}

async function downloadMonthlyTastingPDF() {
  if (!tastingsData.length) {
    await loadTastings();
  }

  const month = Number(document.getElementById("tastingMonth").value);
  const year = Number(document.getElementById("tastingYear").value);

  const filtered = getFilteredTastingsForSelectedMonth()
    .sort((a, b) => normalizeDateKey(a.dateReserved).localeCompare(normalizeDateKey(b.dateReserved)));

  if (!filtered.length) {
    showMessage("tastingMessage", "No tastings found for the selected month.", "error");
    return;
  }

  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF("p", "pt", "letter");

  const margin = 48;
  let y = 60;

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(24);
  pdf.text(`${getMonthName(month)}'s Tasting`, margin, y);

  y += 32;

  const grouped = groupTastingsByDate(filtered);
  const dateKeys = Object.keys(grouped).sort();

  dateKeys.forEach(dateKey => {
    if (y > 700) {
      pdf.addPage();
      y = 60;
    }

    const dateLabel = formatDateOnly(dateKey);

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(16);
    pdf.text(dateLabel, margin, y);

    y += 22;

    grouped[dateKey].forEach(tasting => {
      if (y > 700) {
        pdf.addPage();
        y = 60;
      }

      const googleLink = buildGoogleCalendarLink(tasting);
      const icsLink = buildICSLink(tasting);

      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(13);
      pdf.text(getTastingProductsPlainText(tasting.products) || "Tasting", margin + 18, y);

      y += 17;

      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(12);
      pdf.text(tasting.timeSlot || "", margin + 18, y);

      y += 17;

      if (tasting.notes) {
        pdf.setFontSize(10);
        pdf.text(`Notes: ${tasting.notes}`, margin + 18, y);
        y += 15;
      }

      pdf.setTextColor(31, 94, 255);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(11);

      pdf.textWithLink("Add to Google Calendar", margin + 18, y, {
        url: googleLink
      });

      pdf.textWithLink("Download .ics", margin + 170, y, {
        url: icsLink
      });

      pdf.setTextColor(0, 0, 0);

      y += 28;
    });

    y += 10;
  });

  pdf.save(`${getMonthName(month).toLowerCase()}-${year}-tastings.pdf`);
}

function convertToCSVDate(dateReserved, timeText) {
  const date = new Date(`${normalizeDateKey(dateReserved)} ${timeText}`);

  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");

  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  const ss = "00";

  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss} -0400`;
}

function downloadTastingsCSV() {
  const tastings = getFilteredTastingsForSelectedMonth();

  if (!tastings.length) {
    showMessage("tastingMessage", "No tastings found for selected month.", "error");
    return;
  }

  const rows = [];

  rows.push([
    "Title",
    "Start Time",
    "End Time",
    "Image URL"
  ]);

  tastings.forEach(tasting => {
    const parts = String(tasting.timeSlot || "").split(" - ");

    const startTime = parts[0] || "";
    const endTime = parts[1] || "";

    rows.push([
      getTastingProductsPlainText(tasting.products),
      convertToCSVDate(tasting.dateReserved, startTime),
      convertToCSVDate(tasting.dateReserved, endTime),
      tasting.imageUrl || ""
    ]);
  });

  const csvContent = rows.map(row =>
    row.map(value =>
      `"${String(value).replace(/"/g, '""')}"`
    ).join(",")
  ).join("\n");

  const blob = new Blob([csvContent], {
    type: "text/csv;charset=utf-8;"
  });

  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);

  link.setAttribute("href", url);

  const month = Number(document.getElementById("tastingMonth").value);
  const year = Number(document.getElementById("tastingYear").value);

  link.setAttribute(
    "download",
    `${getMonthName(month).toLowerCase()}-${year}-tastings.csv`
  );

  link.style.visibility = "hidden";

  document.body.appendChild(link);

  link.click();

  document.body.removeChild(link);
}

async function deleteTasting(rowNumber) {
  if (!confirm("Are you sure you want to delete this tasting?")) return;

  try {
    showMessage("tastingMessage", "Deleting tasting...", "");

    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "deleteTasting",
        rowNumber
      })
    });

    const result = await response.json();

    if (result.success) {
      showMessage("tastingMessage", result.message, "success");
      await loadTastings();
    } else {
      showMessage("tastingMessage", result.message, "error");
    }

  } catch {
    showMessage("tastingMessage", "Could not delete tasting.", "error");
  }
}

async function uploadRecountInventoryFile() {
  const fileInput = document.getElementById("recountInventoryFile");
  const file = fileInput.files[0];

  if (!file) {
    showMessage("recountInventoryUploadMessage", "Please choose a Recount Inventory file first.", "error");
    return;
  }

  if (currentUser.role !== "Manager") {
    showMessage("recountInventoryUploadMessage", "Only managers can upload Recount Inventory.", "error");
    return;
  }

  try {
    showMessage("recountInventoryUploadMessage", "Reading Recount Inventory file...", "");

    const data = await file.arrayBuffer();
    const workbook = XLSX.read(data, { type: "array" });
    const firstSheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[firstSheetName];

    const rows = XLSX.utils.sheet_to_json(worksheet, {
      header: 1,
      defval: ""
    });

    if (!rows.length) {
      showMessage("recountInventoryUploadMessage", "The uploaded file is empty.", "error");
      return;
    }

    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "replaceRecountInventory",
        rows
      })
    });

    const result = await response.json();

    if (result.success) {
      showMessage("recountInventoryUploadMessage", result.message, "success");
      fileInput.value = "";
      await loadRecountItems();
    } else {
      showMessage("recountInventoryUploadMessage", result.message, "error");
    }

  } catch {
    showMessage("recountInventoryUploadMessage", "Could not upload Recount Inventory file.", "error");
  }
}

async function loadRecountItems() {
  try {
    const response = await storeFetch(`${SCRIPT_URL}?action=getRecountItems`);
    const result = await response.json();

    if (result.success) {
      recountItems = result.items || [];
      populateRecountDropdown();
    } else {
      showMessage("recountEntryMessage", result.message, "error");
    }
  } catch {
    showMessage("recountEntryMessage", "Could not load recount items.", "error");
  }
}

function populateRecountDropdown() {
  const select = document.getElementById("recountItemSelect");
  if (!select) return;

  select.innerHTML = `<option value="">Select item...</option>`;

  recountItems.forEach((item, index) => {
    const lastSavedText = item.lastSavedBy
      ? `Last saved by ${item.lastSavedBy} at ${formatTimestampEST(item.lastSavedTime)}`
      : "Not counted yet";

    const option = document.createElement("option");
    option.value = index;
    option.textContent = `${item.itemNo} | ${item.description} | ${lastSavedText}`;

    select.appendChild(option);
  });
}

function selectRecountItem() {
  const index = document.getElementById("recountItemSelect").value;

  if (index === "") {
    selectedRecountItem = null;
    clearRecountEntryForm();
    return;
  }

  selectedRecountItem = recountItems[Number(index)];

  document.getElementById("recountItemNo").value = selectedRecountItem.itemNo || "";
  document.getElementById("recountDescription").value = selectedRecountItem.description || "";

  document.getElementById("recountQtyOnHand").value = Number(selectedRecountItem.lastQtyOnHand || 0);
  document.getElementById("recountFloor").value = Number(selectedRecountItem.lastFloor || 0);
  document.getElementById("recountSteel").value = Number(selectedRecountItem.lastSteel || 0);
  document.getElementById("recountBehindSteel").value = Number(selectedRecountItem.lastBehindSteel || 0);

  if (selectedRecountItem.lastSavedBy) {
    showMessage(
      "recountLastSavedInfo",
      `Last Saved by ${selectedRecountItem.lastSavedBy} at ${formatTimestampEST(selectedRecountItem.lastSavedTime)}`,
      "success"
    );
  } else {
    showMessage("recountLastSavedInfo", "Not counted yet.", "");
  }
}

async function submitRecountEntry() {
  if (!selectedRecountItem) {
    showMessage("recountEntryMessage", "Please select an item first.", "error");
    return;
  }

  try {
    showMessage("recountEntryMessage", "Saving recount entry...", "");

    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "saveRecountEntry",
        itemNo: selectedRecountItem.itemNo,
        description: selectedRecountItem.description,
        employee: currentUser.name || currentUser.username || "",
        qtyOnHand: Number(document.getElementById("recountQtyOnHand").value || 0),
        floor: Number(document.getElementById("recountFloor").value || 0),
        steel: Number(document.getElementById("recountSteel").value || 0),
        behindSteel: Number(document.getElementById("recountBehindSteel").value || 0)
      })
    });

    const result = await response.json();

    if (result.success) {
      showMessage("recountEntryMessage", result.message, "success");
      await loadRecountItems();
    } else {
      showMessage("recountEntryMessage", result.message, "error");
    }

  } catch {
    showMessage("recountEntryMessage", "Could not save recount entry.", "error");
  }
}

function clearRecountEntryForm() {
  document.getElementById("recountItemNo").value = "";
  document.getElementById("recountDescription").value = "";
  document.getElementById("recountQtyOnHand").value = 0;
  document.getElementById("recountFloor").value = 0;
  document.getElementById("recountSteel").value = 0;
  document.getElementById("recountBehindSteel").value = 0;
  document.getElementById("recountLastSavedInfo").textContent = "";
}

async function generateRecountReport() {
  if (currentUser.role !== "Manager") {
    showMessage("recountReportMessage", "Only managers can generate this report.", "error");
    return;
  }

  try {
    showMessage("recountReportMessage", "Generating recount report...", "");

    const response = await storeFetch(`${SCRIPT_URL}?action=generateRecountReport`);
    const result = await response.json();

    if (result.success) {
      recountReportData = result.report || [];
      renderRecountReportTable();
      showMessage("recountReportMessage", result.message, "success");
    } else {
      showMessage("recountReportMessage", result.message, "error");
    }

  } catch {
    showMessage("recountReportMessage", "Could not generate recount report.", "error");
  }
}

function renderRecountReportTable() {
  const head = document.getElementById("recountReportHead");
  const body = document.getElementById("recountReportBody");

  if (!head || !body) return;

  head.innerHTML = "";
  body.innerHTML = "";

  if (!recountReportData.length) {
    body.innerHTML = `<tr><td>No report generated yet.</td></tr>`;
    return;
  }

  const headers = recountReportData[0];
  const rows = recountReportData.slice(1);

  const headerRow = document.createElement("tr");

  headers.forEach(header => {
    const th = document.createElement("th");
    th.textContent = header;
    headerRow.appendChild(th);
  });

  head.appendChild(headerRow);

  if (!rows.length) {
    body.innerHTML = `<tr><td colspan="${headers.length}">No recount report rows found.</td></tr>`;
    return;
  }

  rows.forEach(row => {
    const tr = document.createElement("tr");

    row.forEach((cell, index) => {
      const td = document.createElement("td");
      const header = headers[index];
      const val = Number(cell || 0);

      td.textContent = cell;

      if (header === "Count Variance") {
        if (val > 0) {
          td.style.background = "#e6f7ec";
          td.style.color = "#0a7a2f";
          td.style.fontWeight = "bold";
        } else if (val < 0) {
          td.style.background = "#fdeaea";
          td.style.color = "#b00020";
          td.style.fontWeight = "bold";
        }
      }

      tr.appendChild(td);
    });

    body.appendChild(tr);
  });
}

async function downloadRecountReportExcel() {
  if (!recountReportData.length) {
    showMessage("recountReportMessage", "Generate the report first before downloading.", "error");
    return;
  }

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet("Recount Report");

  recountReportData.forEach(row => {
    worksheet.addRow(row);
  });

  const headerRow = worksheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFF4F6F8" }
  };

  const headers = recountReportData[0];
  const varianceCol = headers.indexOf("Count Variance") + 1;

  worksheet.columns.forEach(column => {
    column.width = 18;
  });

  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    const cell = row.getCell(varianceCol);
    const value = Number(cell.value || 0);

    if (value > 0) {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE6F7EC" }
      };
      cell.font = {
        color: { argb: "FF0A7A2F" },
        bold: true
      };
    } else if (value < 0) {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFFDEAEA" }
      };
      cell.font = {
        color: { argb: "FFB00020" },
        bold: true
      };
    }
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });

  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "recount-report.xlsx";
  link.click();

  URL.revokeObjectURL(link.href);
}

async function loadWineBoatStorage(afterSave = false) {
  if (wineBoatLoading || wineBoatClearing || (wineBoatSaving && !afterSave)) return;
  wineBoatLoading = true;
  const spinner = document.getElementById("wineBoatRefreshSpinner");

  try {
    if (spinner) spinner.style.display = "inline-block";

    const response = await storeFetch(
      `${SCRIPT_URL}?action=getWineBoatStorage`
    );

    const result = await response.json();

    if (!result.success) {
      showMessage("wineBoatMessage", result.message, "error");
      return;
    }

    wineBoatMaxUnits = Number(result.maxUnits || 0);
    wineBoatUnits = result.units || {};

    for (let unit = 1; unit <= wineBoatMaxUnits; unit++) {
      if (!Array.isArray(wineBoatUnits[String(unit)])) {
        wineBoatUnits[String(unit)] = [];
      }
    }

    renderWineBoatUnits();

  } catch (error) {
    console.error(error);

    showMessage(
      "wineBoatMessage",
      "Could not load Wine Boat Storage.",
      "error"
    );
  } finally {
    if (spinner) spinner.style.display = "none";
    wineBoatLoading = false;
  }
}

function renderWineBoatUnits() {
  const container = document.getElementById("wineBoatUnits");

  if (!container) return;

  container.innerHTML = "";

  if (!wineBoatMaxUnits) {
    container.innerHTML = `
      <div class="card">
        <p class="muted">No Wine Boat Storage units were found.</p>
      </div>
    `;
    return;
  }

  for (let unit = 1; unit <= wineBoatMaxUnits; unit++) {
    const entries = wineBoatUnits[String(unit)] || [];

    const unitDiv = document.createElement("div");
    unitDiv.className = "wine-boat-unit";
    unitDiv.id = `wineBoatUnitCard-${unit}`;

    unitDiv.innerHTML = `
      <div class="wine-boat-unit-header">
        <div>
          <h2 style="margin:0;">Storage Unit ${unit}</h2>
          <div class="muted" id="wineBoatUnitCount-${unit}">
            ${entries.length} product line(s)
          </div>
        </div>

        <div style="display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;">
          <button type="button" class="danger" onclick="clearWineBoatUnit(${unit})">
            Clear Storage Unit ${unit}
          </button>
          <button type="button" class="primary" onclick="saveWineBoatUnit(${unit})">
            Save Storage Unit ${unit}
          </button>
        </div>
      </div>

      <div class="wine-boat-search-wrap">
        <label>Add Product</label>

        <input
          id="wineBoatSearch-${unit}"
          placeholder="Search by Item No. or Description..."
          autocomplete="off"
          oninput="showWineBoatSuggestions(${unit}, this.value)"
        />

        <div
          id="wineBoatSuggestions-${unit}"
          class="wine-boat-suggestions"
        ></div>
      </div>

      <div class="wine-boat-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Item No.</th>
              <th>Description</th>
              <th>BPC</th>
              <th>Cases</th>
              <th>Loose Bottles</th>
              <th>Total Bottles</th>
              <th>Action</th>
            </tr>
          </thead>

          <tbody id="wineBoatBody-${unit}"></tbody>
        </table>
      </div>

      <div id="wineBoatUnitMessage-${unit}" class="message"></div>
    `;

    container.appendChild(unitDiv);

    renderWineBoatUnitTable(unit);
  }
}

function showWineBoatSuggestions(unit, query) {
  const box = document.getElementById(`wineBoatSuggestions-${unit}`);

  if (!box) return;

  box.innerHTML = "";

  const search = String(query || "").toLowerCase().trim();

  if (!search) {
    box.style.display = "none";
    return;
  }

  const matches = inventory
    .filter(item =>
      String(item.itemNo || "").toLowerCase().includes(search) ||
      String(item.description || "").toLowerCase().includes(search)
    )
    .slice(0, 20);

  if (!matches.length) {
    box.style.display = "none";
    return;
  }

  matches.forEach(item => {
    const option = document.createElement("div");
    option.className = "wine-boat-suggestion";
    option.textContent = `${item.itemNo} - ${item.description}`;

    option.onmousedown = event => {
      event.preventDefault();
      addProductToWineBoat(unit, item);
    };

    box.appendChild(option);
  });

  box.style.display = "block";
}

function addProductToWineBoat(unit, item) {
  const key = String(unit);
  const entries = wineBoatUnits[key] || [];

  const existing = entries.find(entry =>
    String(entry.itemNo) === String(item.itemNo)
  );

  if (existing) {
    showMessage(
      `wineBoatUnitMessage-${unit}`,
      "This product is already in the storage unit.",
      "error"
    );
    return;
  }

  entries.push({
    itemNo: item.itemNo || "",
    description: item.description || "",
    bpc: Number(item.bpc || 0),
    cases: 0,
    looseBottles: 0,
    totalBottles: 0
  });

  wineBoatUnits[key] = entries;

  const searchInput = document.getElementById(`wineBoatSearch-${unit}`);
  const suggestions = document.getElementById(
    `wineBoatSuggestions-${unit}`
  );

  if (searchInput) searchInput.value = "";
  if (suggestions) suggestions.style.display = "none";

  renderWineBoatUnitTable(unit);
}

function renderWineBoatUnitTable(unit) {
  const tbody = document.getElementById(`wineBoatBody-${unit}`);

  if (!tbody) return;

  const entries = wineBoatUnits[String(unit)] || [];
  const count = document.getElementById(`wineBoatUnitCount-${unit}`);
  if (count) count.textContent = `${entries.length} product line(s)`;

  tbody.innerHTML = "";

  if (!entries.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7">This storage unit is empty.</td>
      </tr>
    `;
    return;
  }

  entries.forEach((entry, index) => {
    const bpc = Number(entry.bpc || 0);
    const cases = Number(entry.cases || 0);
    const loose = Number(entry.looseBottles || 0);

    entry.totalBottles = bpc * cases + loose;

    const tr = document.createElement("tr");

    tr.innerHTML = `
      <td>${entry.itemNo}</td>
      <td>${entry.description}</td>

      <td>
        <input
          type="number"
          min="0"
          value="${bpc}"
          onchange="updateWineBoatEntry(${unit}, ${index}, 'bpc', this.value)"
        />
      </td>

      <td>
        <input
          type="number"
          min="0"
          value="${cases}"
          onchange="updateWineBoatEntry(${unit}, ${index}, 'cases', this.value)"
        />
      </td>

      <td>
        <input
          type="number"
          min="0"
          value="${loose}"
          onchange="updateWineBoatEntry(${unit}, ${index}, 'looseBottles', this.value)"
        />
      </td>

      <td>${entry.totalBottles}</td>

      <td>
        <button
          class="danger"
          onclick="removeWineBoatEntry(${unit}, ${index})"
        >
          Remove
        </button>
      </td>
    `;

    tbody.appendChild(tr);
  });
}

function updateWineBoatEntry(unit, index, field, value) {
  const entry = wineBoatUnits[String(unit)][index];

  if (!entry) return;

  entry[field] = Number(value || 0);

  renderWineBoatUnitTable(unit);
}

function removeWineBoatEntry(unit, index) {
  if (!confirm("Remove this product from the storage unit?")) return;

  const entries = wineBoatUnits[String(unit)] || [];

  entries.splice(index, 1);
  wineBoatUnits[String(unit)] = entries;

  renderWineBoatUnitTable(unit);

  showMessage(
    `wineBoatUnitMessage-${unit}`,
    "Product removed. Click Save Storage Unit to confirm the changes.",
    ""
  );
}


async function saveWineBoatUnit(unit) {
  if (wineBoatLoading || wineBoatSaving || wineBoatClearing) {
    showMessage(`wineBoatUnitMessage-${unit}`, "Please wait for the current storage operation to finish.", "error");
    return;
  }
  const entries = wineBoatUnits[String(unit)] || [];
  wineBoatSaving = true;

  try {
    showMessage(
      `wineBoatUnitMessage-${unit}`,
      "Saving storage unit...",
      ""
    );

    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "saveWineBoatUnit",
        storageUnit: unit,
        entries,
        updatedBy:
          currentUser.name ||
          currentUser.username ||
          ""
      })
    });

    const result = await response.json();

    if (result.success) {
      showMessage(
        `wineBoatUnitMessage-${unit}`,
        result.message,
        "success"
      );

      await loadWineBoatStorage(true);
    } else {
      showMessage(
        `wineBoatUnitMessage-${unit}`,
        result.message,
        "error"
      );
    }

  } catch (error) {
    console.error(error);

    showMessage(
      `wineBoatUnitMessage-${unit}`,
      "Could not save this storage unit.",
      "error"
    );
  } finally {
    wineBoatSaving = false;
  }
}

// An empty entries array replaces only the selected unit on the existing backend.
async function clearWineBoatUnit(unit) {
  const messageId = `wineBoatUnitMessage-${unit}`;
  if (!Number.isInteger(unit) || unit < 1 || unit > wineBoatMaxUnits) {
    showMessage(messageId, "Invalid storage unit.", "error");
    return;
  }
  if (wineBoatLoading || wineBoatSaving || wineBoatClearing) {
    showMessage(messageId, "Please wait for the current storage operation to finish.", "error");
    return;
  }
  if (!confirm(`Clear Storage Unit ${unit}? All products and quantities in this unit will be deleted and saved immediately.`)) return;

  wineBoatClearing = true;
  const card = document.getElementById(`wineBoatUnitCard-${unit}`);
  const controls = card ? Array.from(card.querySelectorAll("button, input"), el => [el, el.disabled]) : [];
  controls.forEach(([el]) => { el.disabled = true; });
  const suggestions = document.getElementById(`wineBoatSuggestions-${unit}`);
  if (suggestions) suggestions.style.display = "none";

  try {
    showMessage(messageId, "Clearing storage unit...", "");
    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "saveWineBoatUnit",
        storageUnit: unit,
        entries: [],
        updatedBy: currentUser.name || currentUser.username || ""
      })
    });
    const result = await response.json();
    if (result.success !== true) {
      showMessage(messageId, result.message || "Could not clear this storage unit.", "error");
      return;
    }

    // Do not reload every unit: preserve unsaved changes in other unit cards.
    wineBoatUnits[String(unit)] = [];
    const searchInput = document.getElementById(`wineBoatSearch-${unit}`);
    if (searchInput) searchInput.value = "";
    if (suggestions) suggestions.innerHTML = "";
    renderWineBoatUnitTable(unit);
    const locationInput = document.getElementById("wineBoatLocationSearch");
    if (locationInput) locationInput.value = "";
    showWineBoatLocationSuggestions("");
    showMessage(messageId, `Storage Unit ${unit} cleared successfully.`, "success");
  } catch (error) {
    console.error(error);
    showMessage(messageId, "Could not confirm the clear. Refresh Wine Boat Storage to verify the saved contents before trying again.", "error");
  } finally {
    controls.forEach(([el, wasDisabled]) => { el.disabled = wasDisabled; });
    wineBoatClearing = false;
  }
}

function getUniqueWineBoatProducts() {
  const products = new Map();

  Object.values(wineBoatUnits).forEach(entries => {
    (entries || []).forEach(entry => {
      const itemNo = String(entry.itemNo || "").trim();
      if (!itemNo) return;

      if (!products.has(itemNo)) {
        products.set(itemNo, {
          itemNo,
          description: entry.description || ""
        });
      }
    });
  });

  return Array.from(products.values());
}

function showWineBoatLocationSuggestions(query) {
  const box = document.getElementById("wineBoatLocationSuggestions");
  const results = document.getElementById("wineBoatLocationResults");

  if (!box) return;

  box.innerHTML = "";

  const search = String(query || "").toLowerCase().trim();

  if (!search) {
    box.style.display = "none";

    if (results) {
      results.innerHTML = "";
    }

    clearWineBoatUnitHighlights();
    return;
  }

  const matches = getUniqueWineBoatProducts()
    .filter(product =>
      String(product.itemNo || "").toLowerCase().includes(search) ||
      String(product.description || "").toLowerCase().includes(search)
    )
    .slice(0, 20);

  if (!matches.length) {
    box.style.display = "none";

    if (results) {
      results.innerHTML = `
        <div class="message error">
          No matching product was found in Wine Boat Storage.
        </div>
      `;
    }

    clearWineBoatUnitHighlights();
    return;
  }

  matches.forEach(product => {
    const option = document.createElement("div");
    option.className = "wine-boat-suggestion";
    option.textContent = `${product.itemNo} - ${product.description}`;

    option.onmousedown = event => {
      event.preventDefault();
      selectWineBoatLocationProduct(product);
    };

    box.appendChild(option);
  });

  box.style.display = "block";
}

function selectWineBoatLocationProduct(product) {
  const input = document.getElementById("wineBoatLocationSearch");
  const box = document.getElementById("wineBoatLocationSuggestions");

  if (input) {
    input.value = `${product.itemNo} - ${product.description}`;
  }

  if (box) {
    box.style.display = "none";
  }

  renderWineBoatLocationResults(product.itemNo, product.description);
}

function findWineBoatLocations(itemNo) {
  const locations = [];

  Object.entries(wineBoatUnits).forEach(([unitNumber, entries]) => {
    const matchingEntries = (entries || []).filter(entry =>
      String(entry.itemNo || "").trim() === String(itemNo || "").trim()
    );

    if (!matchingEntries.length) return;

    const totalBottles = matchingEntries.reduce(
      (sum, entry) => sum + Number(entry.totalBottles || 0),
      0
    );

    locations.push({
      unitNumber: Number(unitNumber),
      totalBottles
    });
  });

  return locations.sort((a, b) => a.unitNumber - b.unitNumber);
}

function renderWineBoatLocationResults(itemNo, description) {
  const results = document.getElementById("wineBoatLocationResults");

  if (!results) return;

  const locations = findWineBoatLocations(itemNo);

  clearWineBoatUnitHighlights();

  if (!locations.length) {
    results.innerHTML = `
      <div class="message error">
        ${itemNo} - ${description} is not currently assigned to a storage unit.
      </div>
    `;
    return;
  }

  const totalAcrossUnits = locations.reduce(
    (sum, location) => sum + location.totalBottles,
    0
  );

  results.innerHTML = `
    <div class="wine-boat-location-summary">
      ${itemNo} - ${description}<br>
      Found in ${locations.length} storage unit(s) · ${totalAcrossUnits} total bottle(s)
    </div>

    <div class="wine-boat-location-list">
      ${locations.map(location => `
        <button
          type="button"
          class="wine-boat-location-chip"
          onclick="scrollToWineBoatUnit(${location.unitNumber})"
        >
          Storage Unit ${location.unitNumber}
          (${location.totalBottles} bottles)
        </button>
      `).join("")}
    </div>
  `;

  locations.forEach(location => {
    const unitCard = document.getElementById(
      `wineBoatUnitCard-${location.unitNumber}`
    );

    if (unitCard) {
      unitCard.classList.add("highlighted-unit");
    }
  });
}

function clearWineBoatUnitHighlights() {
  document
    .querySelectorAll(".wine-boat-unit.highlighted-unit")
    .forEach(element => {
      element.classList.remove("highlighted-unit");
    });
}

function scrollToWineBoatUnit(unit) {
  const unitCard = document.getElementById(`wineBoatUnitCard-${unit}`);

  if (!unitCard) return;

  unitCard.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });

  unitCard.classList.add("highlighted-unit");
}

function setupWeeklyBuys() {
  const input = document.getElementById("weeklyBuysWeekDate");
  if (!input) return;

  const today = new Date();
  input.value = toLocalDateInputValue(today);

  changeWeeklyBuysWeek();
}

function toLocalDateInputValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function parseLocalDate(dateString) {
  if (!dateString) return null;

  const [year, month, day] = dateString.split("-").map(Number);

  return new Date(year, month - 1, day);
}

function getMondayForDate(date) {
  const result = new Date(date);
  const day = result.getDay();
  const difference = day === 0 ? -6 : 1 - day;

  result.setDate(result.getDate() + difference);
  result.setHours(0, 0, 0, 0);

  return result;
}

function getSundayForMonday(monday) {
  const sunday = new Date(monday);
  sunday.setDate(sunday.getDate() + 6);
  sunday.setHours(0, 0, 0, 0);

  return sunday;
}

function formatWeeklyBuysHeaderDate(date) {
  return date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric"
  });
}

function changeWeeklyBuysWeek() {
  const input = document.getElementById("weeklyBuysWeekDate");

  if (!input || !input.value) return;

  const selectedDate = parseLocalDate(input.value);
  const monday = getMondayForDate(selectedDate);
  const sunday = getSundayForMonday(monday);

  weeklyBuysWeekStart = toLocalDateInputValue(monday);
  weeklyBuysWeekEnd = toLocalDateInputValue(sunday);

  document.getElementById("weeklyBuysTitle").textContent =
    `Weekly Buys for Week: ${formatWeeklyBuysHeaderDate(monday)} - ${formatWeeklyBuysHeaderDate(sunday)}`;

  loadWeeklyBuys();
}

function goToCurrentWeeklyBuysWeek() {
  const input = document.getElementById("weeklyBuysWeekDate");

  if (!input) return;

  input.value = toLocalDateInputValue(new Date());
  changeWeeklyBuysWeek();
}

async function loadWeeklyBuys() {
  if (!weeklyBuysWeekStart || !weeklyBuysWeekEnd) return;

  const btn = document.getElementById("refreshWeeklyBuysBtn");
  const spinner = document.getElementById("refreshWeeklyBuysSpinner");

  try {
    if (btn) btn.disabled = true;
    if (spinner) spinner.style.display = "inline-block";

    const response = await storeFetch(
      `${SCRIPT_URL}?action=getWeeklyBuys` +
      `&weekStart=${encodeURIComponent(weeklyBuysWeekStart)}` +
      `&weekEnd=${encodeURIComponent(weeklyBuysWeekEnd)}`
    );

    const result = await response.json();

    if (!result.success) {
      showMessage("weeklyBuysMessage", result.message, "error");
      return;
    }

    weeklyBuysEntries = (result.rows || []).map(row => ({
      orderedDate: row.orderedDate || weeklyBuysWeekStart,
      itemNo: row.itemNo || "",
      description: row.description || "",
      bpc: Number(row.bpc || 0),
      btCost: Number(row.btCost || 0),
      newBtCost:
        row.newBtCost === "" ||
        row.newBtCost === null ||
        row.newBtCost === undefined
          ? ""
          : Number(row.newBtCost),
      casesOrdered: Number(row.casesOrdered || 0),
      total: Number(row.total || 0),
      notes: row.notes || ""
    }));

    if (!weeklyBuysEntries.length) {
      weeklyBuysEntries = [createBlankWeeklyBuyEntry()];
    }

    renderWeeklyBuysTable();
    updateWeeklyBuysTotal();

  } catch (error) {
    console.error(error);

    showMessage(
      "weeklyBuysMessage",
      "Could not load Weekly Buys.",
      "error"
    );
  } finally {
    if (btn) btn.disabled = false;
    if (spinner) spinner.style.display = "none";
  }
}

function createBlankWeeklyBuyEntry() {
  return {
    orderedDate: weeklyBuysWeekStart || "",
    itemNo: "",
    description: "",
    bpc: 0,
    btCost: 0,
    newBtCost: "",
    casesOrdered: 0,
    total: 0,
    notes: ""
  };
}

function addWeeklyBuyRow() {
  weeklyBuysEntries.push(createBlankWeeklyBuyEntry());
  renderWeeklyBuysTable();
}

function renderWeeklyBuysTable() {
  const tbody = document.getElementById("weeklyBuysTableBody");

  if (!tbody) return;

  tbody.innerHTML = "";

  if (!weeklyBuysEntries.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="10">No Weekly Buy entries.</td>
      </tr>
    `;
    updateWeeklyBuysTotal();
    return;
  }

  weeklyBuysEntries.forEach((entry, index) => {
    recalculateWeeklyBuyEntry(index);

    const tr = document.createElement("tr");

    tr.innerHTML = `
      <td>
        <input
          type="date"
          value="${entry.orderedDate || ""}"
          min="${weeklyBuysWeekStart}"
          max="${weeklyBuysWeekEnd}"
          onchange="updateWeeklyBuyEntry(${index}, 'orderedDate', this.value)"
        />
      </td>

      <td>
        <input
          class="weekly-buy-readonly"
          value="${entry.itemNo || ""}"
          readonly
        />
      </td>

      <td>
        <input
          id="weeklyBuyDescription-${index}"
          value="${entry.description || ""}"
          placeholder="Search item no. or description..."
          autocomplete="off"
          oninput="showWeeklyBuySuggestions(${index}, this.value, this)"
          onfocus="showWeeklyBuySuggestions(${index}, this.value, this)"
        />
      </td>

      <td>
        <input
          class="weekly-buy-readonly"
          type="number"
          value="${Number(entry.bpc || 0)}"
          readonly
        />
      </td>

      <td>
        <input
          class="weekly-buy-readonly"
          type="number"
          step="0.01"
          value="${Number(entry.btCost || 0).toFixed(2)}"
          readonly
        />
      </td>

      <td>
        <input
          type="number"
          step="0.01"
          min="0"
          value="${
            entry.newBtCost === ""
              ? ""
              : Number(entry.newBtCost).toFixed(2)
          }"
          placeholder="Optional"
          onchange="updateWeeklyBuyEntry(${index}, 'newBtCost', this.value)"
        />
      </td>

      <td>
        <input
          type="number"
          min="0"
          step="1"
          value="${Number(entry.casesOrdered || 0)}"
          onchange="updateWeeklyBuyEntry(${index}, 'casesOrdered', this.value)"
        />
      </td>

      <td>
        <input
          class="weekly-buy-readonly"
          value="$${Number(entry.total || 0).toFixed(2)}"
          readonly
        />
      </td>

      <td>
        <input
          value="${entry.notes || ""}"
          placeholder="Optional notes"
          onchange="updateWeeklyBuyEntry(${index}, 'notes', this.value)"
        />
      </td>

      <td>
        <button
          class="danger"
          onclick="removeWeeklyBuyEntry(${index})"
        >
          Remove
        </button>
      </td>
    `;

    tbody.appendChild(tr);
  });

  updateWeeklyBuysTotal();
}

let activeWeeklyBuySuggestionIndex = null;

function showWeeklyBuySuggestions(index, query, inputElement) {
  const box = document.getElementById("globalWeeklyBuySuggestions");

  if (!box || !inputElement) return;

  activeWeeklyBuySuggestionIndex = index;
  weeklyBuysEntries[index].description = query;

  const search = String(query || "").toLowerCase().trim();

  if (!search) {
    closeWeeklyBuySuggestions();
    return;
  }

  const matches = inventory
    .filter(item =>
      String(item.itemNo || "").toLowerCase().includes(search) ||
      String(item.description || "").toLowerCase().includes(search)
    )
    .slice(0, 20);

  if (!matches.length) {
    closeWeeklyBuySuggestions();
    return;
  }

  const rect = inputElement.getBoundingClientRect();

  box.style.left = `${rect.left}px`;
  box.style.top = `${rect.bottom + 4}px`;
  box.style.width = `${rect.width}px`;
  box.innerHTML = "";

  matches.forEach(item => {
    const option = document.createElement("div");
    option.className = "global-weekly-buy-suggestion";
    option.textContent = `${item.itemNo} - ${item.description}`;

    option.onmousedown = event => {
      event.preventDefault();
      selectWeeklyBuyProduct(index, item);
      closeWeeklyBuySuggestions();
    };

    box.appendChild(option);
  });

  box.style.display = "block";
}

function closeWeeklyBuySuggestions() {
  const box = document.getElementById("globalWeeklyBuySuggestions");

  if (box) {
    box.style.display = "none";
    box.innerHTML = "";
  }

  activeWeeklyBuySuggestionIndex = null;
}

async function selectWeeklyBuyProduct(index, item) {
  const entry = weeklyBuysEntries[index];

  if (!entry) return;

  entry.itemNo = item.itemNo || "";
  entry.description = item.description || "";
  entry.btCost = Number(item.costEa || item.avgCost || 0);

  let productBPC = Number(item.bpc || 0);

  if (!productBPC) {
    const enteredBPC = prompt(
      `${entry.description} does not have a BPC saved.\n\nEnter the correct Bottles Per Case:`
    );

    if (enteredBPC === null) {
      entry.bpc = 0;

      showMessage(
        "weeklyBuysMessage",
        "BPC was not entered. This product cannot calculate a total until a valid BPC is provided.",
        "error"
      );

      closeWeeklyBuySuggestions();
      renderWeeklyBuysTable();
      return;
    }

    productBPC = Number(enteredBPC);

    if (!Number.isInteger(productBPC) || productBPC <= 0) {
      entry.bpc = 0;

      showMessage(
        "weeklyBuysMessage",
        "Please enter a valid whole-number BPC greater than zero.",
        "error"
      );

      closeWeeklyBuySuggestions();
      renderWeeklyBuysTable();
      return;
    }

    const saved = await saveMissingProductBPC(
      entry.itemNo,
      productBPC
    );

    if (!saved) {
      entry.bpc = 0;
      closeWeeklyBuySuggestions();
      renderWeeklyBuysTable();
      return;
    }

    // Update the currently loaded inventory object too.
    item.bpc = productBPC;
  }

  entry.bpc = productBPC;

  recalculateWeeklyBuyEntry(index);
  closeWeeklyBuySuggestions();
  renderWeeklyBuysTable();
}

function updateWeeklyBuyEntry(index, field, value) {
  const entry = weeklyBuysEntries[index];

  if (!entry) return;

  const numericFields = [
    "bpc",
    "btCost",
    "casesOrdered"
  ];

  if (field === "newBtCost") {
    entry.newBtCost = value === "" ? "" : Number(value || 0);
  } else if (numericFields.includes(field)) {
    entry[field] = Number(value || 0);
  } else {
    entry[field] = value;
  }

  recalculateWeeklyBuyEntry(index);
  renderWeeklyBuysTable();
}

function recalculateWeeklyBuyEntry(index) {
  const entry = weeklyBuysEntries[index];

  if (!entry) return;

  const hasNewCost =
    entry.newBtCost !== "" &&
    entry.newBtCost !== null &&
    entry.newBtCost !== undefined;

  const effectiveCost = hasNewCost
    ? Number(entry.newBtCost || 0)
    : Number(entry.btCost || 0);

  entry.total =
    effectiveCost *
    Number(entry.bpc || 0) *
    Number(entry.casesOrdered || 0);
}

function removeWeeklyBuyEntry(index) {
  weeklyBuysEntries.splice(index, 1);

  if (!weeklyBuysEntries.length) {
    weeklyBuysEntries.push(createBlankWeeklyBuyEntry());
  }

  renderWeeklyBuysTable();
}

function updateWeeklyBuysTotal() {
  const total = weeklyBuysEntries.reduce(
    (sum, entry) => sum + Number(entry.total || 0),
    0
  );

  const totalElement = document.getElementById("weeklyBuysTotal");

  if (totalElement) {
    totalElement.textContent = `Total Cost: $${total.toFixed(2)}`;
  }
}

async function saveWeeklyBuys() {
  if (currentUser.role !== "Manager") {
    showMessage(
      "weeklyBuysMessage",
      "Only managers can save Weekly Buys.",
      "error"
    );
    return;
  }

  const validEntries = weeklyBuysEntries.filter(entry =>
    entry.itemNo &&
    entry.description &&
    entry.orderedDate &&
    Number(entry.casesOrdered || 0) > 0
  );

  if (!validEntries.length) {
    showMessage(
      "weeklyBuysMessage",
      "Add at least one valid Weekly Buy entry.",
      "error"
    );
    return;
  }

  const btn = document.getElementById("saveWeeklyBuysBtn");
  const spinner = document.getElementById("saveWeeklyBuysSpinner");

  try {
    if (btn) btn.disabled = true;
    if (spinner) spinner.style.display = "inline-block";

    showMessage(
      "weeklyBuysMessage",
      "Saving Weekly Buys...",
      ""
    );

    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "saveWeeklyBuys",
        weekStart: weeklyBuysWeekStart,
        weekEnd: weeklyBuysWeekEnd,
        entries: validEntries,
        savedBy:
          currentUser.name ||
          currentUser.username ||
          ""
      })
    });

    const result = await response.json();

    if (result.success) {
      showMessage(
        "weeklyBuysMessage",
        result.message,
        "success"
      );

      await loadWeeklyBuys();
    } else {
      showMessage(
        "weeklyBuysMessage",
        result.message,
        "error"
      );
    }

  } catch (error) {
    console.error(error);

    showMessage(
      "weeklyBuysMessage",
      "Could not save Weekly Buys.",
      "error"
    );
  } finally {
    if (btn) btn.disabled = false;
    if (spinner) spinner.style.display = "none";
  }
}

async function saveMissingProductBPC(itemNo, bpc) {
  try {
    showMessage(
      "weeklyBuysMessage",
      "Saving product BPC...",
      ""
    );

    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "saveProductBPC",
        itemNo,
        bpc
      })
    });

    const result = await response.json();

    if (!result.success) {
      showMessage(
        "weeklyBuysMessage",
        result.message || "Could not save BPC.",
        "error"
      );

      return false;
    }

    // Update every matching product in the loaded inventory array.
    inventory.forEach(product => {
      if (
        String(product.itemNo || "").trim() ===
        String(itemNo || "").trim()
      ) {
        product.bpc = bpc;
      }
    });

    showMessage(
      "weeklyBuysMessage",
      result.message,
      "success"
    );

    return true;

  } catch (error) {
    console.error(error);

    showMessage(
      "weeklyBuysMessage",
      "Could not save the product BPC.",
      "error"
    );

    return false;
  }
}

function downloadSelectedWeeklyBuyOptions() {
  const wholeWeek = document.getElementById("downloadWholeWeek");

  const selectedDays = Array.from(
    document.querySelectorAll(".weeklyBuyDayDownload:checked")
  ).map(box => box.value);

  if (!wholeWeek.checked && selectedDays.length === 0) {
    alert("Please select the whole week or at least one day.");
    return;
  }

  if (wholeWeek.checked) {
    downloadWeeklyBuysExcelForEntries(
      weeklyBuysEntries,
      weeklyBuysWeekStart,
      weeklyBuysWeekEnd
    );

    closeWeeklyBuyDownloadMenu();
    return;
  }

  const filteredEntries = weeklyBuysEntries.filter(entry =>
    selectedDays.includes(entry.orderedDate)
  );

  downloadWeeklyBuysExcelForEntries(
    filteredEntries,
    selectedDays[0],
    selectedDays[selectedDays.length - 1]
  );

  closeWeeklyBuyDownloadMenu();
}

async function downloadWeeklyBuysExcelForEntries(entries, startDate, endDate) {
  const validEntries = entries.filter(entry =>
    entry.itemNo &&
    entry.description &&
    entry.orderedDate
  );

  if (!validEntries.length) {
    alert("No Weekly Buys found for the selected option.");
    return;
  }

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet("Weekly Buys");

  worksheet.addRow([
    "Week Start",
    "Week End",
    "Ordered Date",
    "Item No.",
    "Description",
    "BPC",
    "BT Cost",
    "New BT Cost",
    "Cases Ordered",
    "$ Total",
    "Notes"
  ]);

  validEntries.forEach(entry => {
    const hasNewCost =
      entry.newBtCost !== "" &&
      entry.newBtCost !== null &&
      entry.newBtCost !== undefined;

    const effectiveCost = hasNewCost
      ? Number(entry.newBtCost || 0)
      : Number(entry.btCost || 0);

    const total =
      effectiveCost *
      Number(entry.bpc || 0) *
      Number(entry.casesOrdered || 0);

    worksheet.addRow([
      weeklyBuysWeekStart,
      weeklyBuysWeekEnd,
      entry.orderedDate || "",
      entry.itemNo || "",
      entry.description || "",
      Number(entry.bpc || 0),
      Number(entry.btCost || 0),
      hasNewCost ? Number(entry.newBtCost || 0) : "",
      Number(entry.casesOrdered || 0),
      total,
      entry.notes || ""
    ]);
  });

  worksheet.getRow(1).font = { bold: true };

  worksheet.getColumn(5).width = 35;
  worksheet.getColumn(11).width = 35;

  worksheet.getColumn(7).numFmt = "$0.00";
  worksheet.getColumn(8).numFmt = "$0.00";
  worksheet.getColumn(10).numFmt = "$0.00";

  const totalRow = worksheet.rowCount + 2;

  worksheet.getCell(`I${totalRow}`).value = "Total Cost:";
  worksheet.getCell(`I${totalRow}`).font = { bold: true };

  worksheet.getCell(`J${totalRow}`).value = {
    formula: `SUM(J2:J${worksheet.rowCount-1})`
  };

  worksheet.getCell(`J${totalRow}`).numFmt = "$0.00";
  worksheet.getCell(`J${totalRow}`).font = { bold: true };

  const buffer = await workbook.xlsx.writeBuffer();

  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });

  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);

  link.href = url;

  if (startDate === weeklyBuysWeekStart && endDate === weeklyBuysWeekEnd) {
    link.download =
      `weekly-buys-${weeklyBuysWeekStart}-to-${weeklyBuysWeekEnd}.xlsx`;
  } else {
    link.download =
      `weekly-buys-${startDate}-to-${endDate}.xlsx`;
  }

  document.body.appendChild(link);
  link.click();
  link.remove();

  URL.revokeObjectURL(url);
}


async function downloadExistingInventoryOnly() {
  try {
    showMessage(
      "inventoryReportMessage",
      "Preparing existing inventory Excel file...",
      ""
    );

    const response = await storeFetch(
      `${SCRIPT_URL}?action=getExistingInventoryOnly`
    );

    const result = await response.json();

    if (!result.success) {
      showMessage(
        "inventoryReportMessage",
        result.message || "Could not retrieve existing inventory.",
        "error"
      );
      return;
    }

    const rows = Array.isArray(result.rows)
      ? result.rows
      : [];

    if (rows.length <= 1) {
      showMessage(
        "inventoryReportMessage",
        "No existing inventory rows were found.",
        "error"
      );
      return;
    }

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Existing Inventory");

    rows.forEach(row => {
      const cleanedRow = row.map(value => {
        if (value === "" || value === null || value === undefined) {
          return null;
        }
    
        return value;
      });
    
      worksheet.addRow(cleanedRow);
    });

    const headerRow = worksheet.getRow(1);
    headerRow.font = { bold: true };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFF4F6F8" }
    };

    worksheet.columns.forEach((column, index) => {
      if (index === 1) {
        column.width = 34;
      } else if (index === 8 || index === 9) {
        column.width = 28;
      } else {
        column.width = 16;
      }
    });

    worksheet.views = [
      { state: "frozen", ySplit: 1 }
    ];

    const buffer = await workbook.xlsx.writeBuffer();

    const blob = new Blob(
      [buffer],
      {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      }
    );

    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    const today = new Date();
    
    const formattedDate = [
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
      today.getFullYear()
    ].join("-");
    
    link.download =
      `Inventory Report with Vendors_${formattedDate}.xlsx`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(link.href);

    showMessage(
      "inventoryReportMessage",
      `Existing inventory downloaded successfully. ${rows.length - 1} item row(s) exported.`,
      "success"
    );

  } catch (error) {
    console.error(error);

    showMessage(
      "inventoryReportMessage",
      "Could not download existing inventory.",
      "error"
    );
  }
}

function openWeeklyBuyDownloadMenu() {
  if (!weeklyBuysWeekStart || !weeklyBuysWeekEnd) {
    showMessage(
      "weeklyBuysMessage",
      "Please select a week first.",
      "error"
    );
    return;
  }

  const modal = document.getElementById("weeklyBuyDownloadModal");
  const container = document.getElementById("weeklyBuyDownloadOptions");

  const start = new Date(weeklyBuysWeekStart + "T00:00:00");

  const days = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday"
  ];

  const totalItems = weeklyBuysEntries.filter(entry =>
    entry.itemNo &&
    entry.description &&
    entry.orderedDate
  ).length;

  let html = `
    <label class="download-option whole-week">
      <input
        type="checkbox"
        id="downloadWholeWeek"
        onchange="handleWholeWeekDownloadToggle()"
      >
  
      <div class="download-option-text">
        <div class="download-option-title">
          Download the whole week
        </div>
  
        <div class="download-option-count">
          ${totalItems} ${totalItems === 1 ? "Item" : "Items"}
        </div>
      </div>
    </label>
  `;

  days.forEach((dayName, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);

    const isoDate = formatDateISO(date);

    const itemCount = weeklyBuysEntries.filter(entry =>
      entry.orderedDate === isoDate &&
      entry.itemNo &&
      entry.description
    ).length;

    html += `
      <label class="download-option weekly-buy-day-option">
        <input
          type="checkbox"
          class="weeklyBuyDayDownload"
          value="${isoDate}"
          onchange="handleDayDownloadToggle()"
        >
    
        <div class="download-option-text">
          <div class="download-option-title">
            ${formatDateShort(date)} · ${dayName}
          </div>
    
          <div class="download-option-count">
            ${itemCount} ${itemCount === 1 ? "Item" : "Items"}
          </div>
        </div>
      </label>
    `;
  });

  container.innerHTML = html;
  modal.style.display = "flex";
}

function closeWeeklyBuyDownloadMenu() {
  document.getElementById("weeklyBuyDownloadModal").style.display = "none";
}

function handleWholeWeekDownloadToggle() {
  const wholeWeek = document.getElementById("downloadWholeWeek");
  const dayBoxes = document.querySelectorAll(".weeklyBuyDayDownload");

  dayBoxes.forEach(box => {
    box.disabled = wholeWeek.checked;

    if (wholeWeek.checked) {
      box.checked = false;
    }
  });
}

function handleDayDownloadToggle() {
  const wholeWeek = document.getElementById("downloadWholeWeek");
  const dayBoxes = Array.from(
    document.querySelectorAll(".weeklyBuyDayDownload")
  );

  const anyDaySelected = dayBoxes.some(box => box.checked);

  wholeWeek.disabled = anyDaySelected;

  if (anyDaySelected) {
    wholeWeek.checked = false;
  }
}

function formatDateShort(date) {
  return date.toLocaleDateString("en-US", {
    month: "2-digit",
    day: "2-digit",
    year: "2-digit"
  });
}

function formatDateISO(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function normalizeBarcode(value) {
  const digitsOnly = String(value || "")
    .trim()
    .replace(/\D/g, "");

  const withoutLeadingZeros = digitsOnly.replace(/^0+/, "");

  return digitsOnly ? (withoutLeadingZeros || "0") : "";
}
  


// WPM 2.0: navigation preference only; no effect on store access or form state.
function initializeEmployeeSidebar() {
  const workspace = document.getElementById('employeeWorkspace');
  const menu = document.getElementById('employeeSidebar');
  const toggle = document.getElementById('sidebarToggle');
  if (!workspace || !menu || !toggle || toggle.dataset.initialized) return;
  toggle.dataset.initialized = 'true';
  const desktop = window.matchMedia('(min-width: 1200px)');
  const preferences = { desktop: null, compact: null };
  const storageKey = () => 'wpm2.employee.sidebar.' + (desktop.matches ? 'desktop' : 'compact');
  const mode = () => desktop.matches ? 'desktop' : 'compact';
  function savedPreference() {
    let value = preferences[mode()];
    if (value === null) {
      try { value = localStorage.getItem(storageKey()); } catch (_) { /* Optional preference. */ }
    }
    return value === 'open' ? true : value === 'closed' ? false : desktop.matches;
  }
  function render(open, remember = false) {
    if (!open && menu.contains(document.activeElement)) toggle.focus();
    workspace.classList.toggle('wpm-sidebar-collapsed', !open);
    toggle.setAttribute('aria-expanded', String(open));
    const label = open ? 'Hide navigation menu' : 'Show navigation menu';
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
    if (remember) {
      const value = open ? 'open' : 'closed';
      preferences[mode()] = value;
      try { localStorage.setItem(storageKey(), value); } catch (_) { /* Keep working without storage. */ }
    }
  }
  toggle.hidden = false;
  render(savedPreference());
  toggle.addEventListener('click', () => render(toggle.getAttribute('aria-expanded') !== 'true', true));
  const onLayoutChange = () => render(savedPreference());
  if (desktop.addEventListener) desktop.addEventListener('change', onLayoutChange);
  else if (desktop.addListener) desktop.addListener(onLayoutChange);
  // Keep the expanded desktop sidebar below the existing sticky header.
  const header = toggle.closest('header');
  if (header) {
    const measure = () => workspace.style.setProperty('--wpm-header-height', Math.ceil(header.getBoundingClientRect().height) + 'px');
    measure();
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(measure).observe(header);
    else window.addEventListener('resize', measure);
  }
}
