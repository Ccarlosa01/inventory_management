let pendingVendorDatabaseItems = [];
let vendorDatabaseVendorOptions = [];
let vendorDatabaseSalesRepOptions = [];
let vendorDatabasePromptIndex = 0;

function startVendorDatabasePrompt(
  items,
  vendors,
  salesReps
) {
  pendingVendorDatabaseItems =
    Array.isArray(items) ? [...items] : [];

  vendorDatabaseVendorOptions =
    Array.isArray(vendors) ? [...vendors] : [];

  vendorDatabaseSalesRepOptions =
    Array.isArray(salesReps) ? [...salesReps] : [];

  vendorDatabasePromptIndex = 0;

  if (!pendingVendorDatabaseItems.length) {
    return;
  }

  const modal =
    document.getElementById("vendorDatabaseModal");

  modal.classList.add("show");
  modal.setAttribute("aria-hidden", "false");

  renderVendorDatabasePrompt();
}

function renderVendorDatabasePrompt() {
  const item =
    pendingVendorDatabaseItems[
      vendorDatabasePromptIndex
    ];

  if (!item) {
    finishVendorDatabasePrompt();
    return;
  }

  document.getElementById(
    "vendorDatabaseProgress"
  ).textContent =
    `Item ${vendorDatabasePromptIndex + 1} of ${pendingVendorDatabaseItems.length}`;

  document.getElementById(
    "vendorDatabaseItem"
  ).textContent =
    `Item No. ${item.itemNo || ""}`;

  document.getElementById(
    "vendorDatabaseDescription"
  ).textContent =
    item.description || "";

  document.getElementById(
    "vendorDatabaseQty"
  ).textContent =
    `Qty On Hand: ${item.qtyOnHand ?? ""}`;

  populateVendorDatabaseSelect(
    "vendorDatabaseVendorSelect",
    vendorDatabaseVendorOptions,
    item.vendor || "",
    "Select Vendor",
    "+ Add New Vendor"
  );

  populateVendorDatabaseSelect(
    "vendorDatabaseSalesRepSelect",
    vendorDatabaseSalesRepOptions,
    item.salesRep || "",
    "Select Sales Rep",
    "+ Add New Sales Rep"
  );

  document.getElementById(
    "vendorDatabaseNewVendor"
  ).value = "";

  document.getElementById(
    "vendorDatabaseNewSalesRep"
  ).value = "";

  document.getElementById(
    "vendorDatabaseNewVendor"
  ).style.display = "none";

  document.getElementById(
    "vendorDatabaseNewSalesRep"
  ).style.display = "none";

  document.getElementById(
    "vendorDatabaseError"
  ).textContent = "";

  const saveBtn =
    document.getElementById(
      "saveVendorDatabaseBtn"
    );

  saveBtn.disabled = false;
  saveBtn.textContent =
    vendorDatabasePromptIndex ===
    pendingVendorDatabaseItems.length - 1
      ? "Save & Finish"
      : "Save & Continue";
}

function populateVendorDatabaseSelect(
  selectId,
  values,
  selectedValue,
  placeholder,
  addNewLabel
) {
  const select =
    document.getElementById(selectId);

  select.innerHTML = "";

  const placeholderOption =
    document.createElement("option");

  placeholderOption.value = "";
  placeholderOption.textContent =
    placeholder;

  select.appendChild(
    placeholderOption
  );

  const uniqueValues =
    [...new Set(
      (values || [])
        .map(value =>
          String(value || "").trim()
        )
        .filter(Boolean)
    )].sort((a, b) =>
      a.localeCompare(b)
    );

  uniqueValues.forEach(value => {
    const option =
      document.createElement("option");

    option.value = value;
    option.textContent = value;

    select.appendChild(option);
  });

  const addNewOption =
    document.createElement("option");

  addNewOption.value = "__new__";
  addNewOption.textContent =
    addNewLabel;

  select.appendChild(addNewOption);

  if (
    selectedValue &&
    !uniqueValues.includes(selectedValue)
  ) {
    const existingOption =
      document.createElement("option");

    existingOption.value =
      selectedValue;

    existingOption.textContent =
      selectedValue;

    select.insertBefore(
      existingOption,
      addNewOption
    );
  }

  select.value =
    selectedValue || "";
}

function handleVendorDatabaseSelectChange(
  type
) {
  const isVendor =
    type === "vendor";

  const select =
    document.getElementById(
      isVendor
        ? "vendorDatabaseVendorSelect"
        : "vendorDatabaseSalesRepSelect"
    );

  const input =
    document.getElementById(
      isVendor
        ? "vendorDatabaseNewVendor"
        : "vendorDatabaseNewSalesRep"
    );

  const isNew =
    select.value === "__new__";

  input.style.display =
    isNew ? "block" : "none";

  if (isNew) {
    input.focus();
  } else {
    input.value = "";
  }
}

function getVendorDatabaseSelectedValue(
  type
) {
  const isVendor =
    type === "vendor";

  const select =
    document.getElementById(
      isVendor
        ? "vendorDatabaseVendorSelect"
        : "vendorDatabaseSalesRepSelect"
    );

  if (select.value !== "__new__") {
    return String(
      select.value || ""
    ).trim();
  }

  return String(
    document.getElementById(
      isVendor
        ? "vendorDatabaseNewVendor"
        : "vendorDatabaseNewSalesRep"
    ).value || ""
  ).trim();
}

async function saveCurrentVendorDatabaseAssignment() {
  const item =
    pendingVendorDatabaseItems[
      vendorDatabasePromptIndex
    ];

  if (!item) {
    finishVendorDatabasePrompt();
    return;
  }

  const vendor =
    getVendorDatabaseSelectedValue(
      "vendor"
    );

  const salesRep =
    getVendorDatabaseSelectedValue(
      "salesRep"
    );

  const errorEl =
    document.getElementById(
      "vendorDatabaseError"
    );

  if (!vendor || !salesRep) {
    errorEl.textContent =
      "Please select or add both a Vendor and Sales Rep.";
    return;
  }

  const saveBtn =
    document.getElementById(
      "saveVendorDatabaseBtn"
    );

  saveBtn.disabled = true;
  saveBtn.textContent = "Saving...";
  errorEl.textContent = "";

  try {
    const response =
      await storeFetch(SCRIPT_URL, {
        method: "POST",
        body: JSON.stringify({
          action:
            "saveVendorDatabaseAssignment",
          itemNo:
            item.itemNo || "",
          description:
            item.description || "",
          vendor,
          salesRep
        })
      });

    const result =
      await response.json();

    if (!result.success) {
      errorEl.textContent =
        result.message ||
        "Could not save Vendor/Sales Rep.";

      saveBtn.disabled = false;
      saveBtn.textContent =
        "Save & Continue";

      return;
    }

    vendorDatabaseVendorOptions =
      Array.isArray(result.vendors)
        ? result.vendors
        : vendorDatabaseVendorOptions;

    vendorDatabaseSalesRepOptions =
      Array.isArray(result.salesReps)
        ? result.salesReps
        : vendorDatabaseSalesRepOptions;

    vendorDatabasePromptIndex++;

    if (
      vendorDatabasePromptIndex >=
      pendingVendorDatabaseItems.length
    ) {
      finishVendorDatabasePrompt();
      return;
    }

    renderVendorDatabasePrompt();

  } catch (error) {
    console.error(error);

    errorEl.textContent =
      "Could not save Vendor/Sales Rep.";

    saveBtn.disabled = false;
    saveBtn.textContent =
      "Save & Continue";
  }
}

async function finishVendorDatabasePrompt() {
  const modal =
    document.getElementById(
      "vendorDatabaseModal"
    );

  modal.classList.remove("show");
  modal.setAttribute(
    "aria-hidden",
    "true"
  );

  pendingVendorDatabaseItems = [];
  vendorDatabasePromptIndex = 0;

  /*
   * Refresh inventory so the newly saved Vendor/Sales Rep values
   * are immediately available everywhere else in the app.
   */
  try {
    await loadInventory();
  } catch (error) {
    console.error(error);
  }

  showMessage(
    "magstarInventoryMessage",
    "Magstar inventory uploaded successfully. Vendor and Sales Rep information is up to date.",
    "success"
  );

  showMagstarBHModal();
}


function getSpreadsheetXmlRows(xmlText) {
  const xml=new DOMParser().parseFromString(xmlText,'application/xml');
  if(xml.querySelector('parsererror'))throw Error('Invalid XML file.');
  const sheet=xml.getElementsByTagNameNS('*','Worksheet')[0];
  const table=sheet&&sheet.getElementsByTagNameNS('*','Table')[0];
  if(!table)throw Error('Expected a SpreadsheetML worksheet.');
  const rows=[];let i=0;
  for(const row of Array.from(table.children).filter(el=>el.localName==='Row')){
    const n=row.getAttributeNS('urn:schemas-microsoft-com:office:spreadsheet','Index')||row.getAttribute('ss:Index');
    if(n)i=Number(n)-1;
    if(!Number.isInteger(i)||i<0||i>250000)throw Error('Invalid XML row index.');
    while(rows.length<=i)rows.push([]);
    rows[i++]=getSpreadsheetXmlRowCells(row);
  }
  return rows;
}

function getSpreadsheetXmlRowCells(rowElement) {
  const cells = Array.from(rowElement.children).filter(
    element => element.localName === "Cell"
  );

  const values = [];
  let columnIndex = 0;

  cells.forEach(cell => {
    const indexAttribute =
      cell.getAttribute("ss:Index") ||
      cell.getAttributeNS(
        "urn:schemas-microsoft-com:office:spreadsheet",
        "Index"
      );

    if (indexAttribute) {
      columnIndex = Number(indexAttribute) - 1;
    }

    const dataElement = Array.from(cell.children).find(
      child => child.localName === "Data"
    );

    if (!Number.isInteger(columnIndex)||columnIndex<0||columnIndex>1000) throw Error('Invalid XML column index.');
    const value=dataElement?dataElement.textContent:'';
    // Keep SKU and item identifiers as text; convert numeric measure columns only.
    values[columnIndex] = (columnIndex>=4 && value!=='' && dataElement && (dataElement.getAttribute('ss:Type')||dataElement.getAttributeNS('urn:schemas-microsoft-com:office:spreadsheet','Type'))==='Number') ? Number(value) : value;

    columnIndex++;
  });

  return values;
}

function buildModernMagstarInventoryRows(sheetRows) {
  if (sheetRows.length < 4) {
    throw new Error("The Magstar file does not contain inventory rows.");
  }

  /*
   * Magstar headers are now on row 3.
   * Data begins on row 4.
   */
  const headers = sheetRows[2].map(value =>
    String(value ?? "").trim()
  );

  const expectedHeaders = [
    "Item Number",
    "SKU/UPC",
    "Description",
    "Location",
    "Zone/List Price",
    "WAC",
    "Qty On Hand",
    "GPM%"
  ];

  const headersValid = expectedHeaders.every(
    (header, index) => headers[index] === header
  );

  if (!headersValid) {
    return null;
  }

  return sheetRows
    .slice(3)
    .filter(row => {
      const sku = String(row[1] ?? "").trim();
      const description = String(row[2] ?? "").trim();
      return sku || description;
    })
    .map(row => [
      "",             // A
      row[1] ?? "",   // B - Item No. <- SKU/UPC
      row[2] ?? "",   // C - Description
      "",             // D
      "",             // E
      row[6] ?? "",   // F - Qty On Hand
      "",             // G
      row[5] ?? "",   // H - Avg Cost / WAC
      row[4] ?? "",   // I - Base Price
      "",             // J
      row[7] ?? ""    // K - Gross M %
    ]);
}

function buildMagstarBHRows(sheetRows) {
  if (sheetRows.length < 4) {
    throw new Error(
      "The Magstar B&H report does not contain inventory rows."
    );
  }

  /*
   * Magstar B&H headers are now on row 3.
   * Data begins on row 4.
   */
  const headers = sheetRows[2].map(value =>
    String(value ?? "").trim()
  );

  const expectedHeaders = [
    "Item Number",
    "SKU/UPC",
    "Description",
    "Location",
    "Zone/List Price",
    "WAC",
    "Qty On Hand",
    "GPM%"
  ];

  const headersValid = expectedHeaders.every(
    (header, index) => headers[index] === header
  );

  if (!headersValid) {
    throw new Error(
      "The uploaded file does not match the expected Magstar B&H report format."
    );
  }

  return sheetRows
    .slice(3)
    .filter(row => {
      const itemNumber = String(row[0] ?? "").trim();
      const skuUpc = String(row[1] ?? "").trim();
      return itemNumber || skuUpc;
    })
    .map(row => ({
      itemNumber: row[0] ?? "",
      skuUpc: row[1] ?? "",
      qtyOnHand: row[6] ?? 0
    }));
}


async function uploadMagstarInventory() {
  const fileInput = document.getElementById("magstarInventoryFile");
  const file = fileInput.files[0];

  if (!file) {
    showMessage(
      "magstarInventoryMessage",
      "Please choose a Magstar inventory file first.",
      "error"
    );
    return;
  }

  if (currentUser.role !== "Manager") {
    showMessage(
      "magstarInventoryMessage",
      "Only managers can upload inventory.",
      "error"
    );
    return;
  }

  const fileName = String(file.name || "").toLowerCase();

  if (
    !fileName.endsWith(".xlsx") &&
    !fileName.endsWith(".xls") &&
    !fileName.endsWith(".xml")
  ) {
    showMessage(
      "magstarInventoryMessage",
      "Please upload a Magstar .xlsx, .xls, or .xml file.",
      "error"
    );
    return;
  }

  try {
    showMessage(
      "magstarInventoryMessage",
      "Reading Magstar inventory file...",
      ""
    );

    let rows = [];

    if (fileName.endsWith(".xml")) {
      const xmlText = await file.text();
      const sheetRows = getSpreadsheetXmlRows(xmlText);

      rows = buildModernMagstarInventoryRows(sheetRows);
      if (rows === null) throw Error("Expected Magstar headers on row 3 (columns A:H).");

    } else {
      const data = await file.arrayBuffer();

      const workbook = XLSX.read(data, {
        type: "array"
      });

      const worksheet =
        workbook.Sheets[workbook.SheetNames[0]];

      const sheetRows = XLSX.utils.sheet_to_json(
        worksheet,
        {
          header: 1,
          range: 0, blankrows: true,
          defval: ""
        }
      );

      const modernRows =
        buildModernMagstarInventoryRows(sheetRows);

      if (modernRows === null) {
        showMessage(
          "magstarInventoryMessage",
          "The uploaded file does not match the expected Magstar inventory format.",
          "error"
        );
        return;
      }

      rows = modernRows;
    }

    if (!rows.length) {
      showMessage(
        "magstarInventoryMessage",
        "No inventory rows were found in the Magstar file.",
        "error"
      );
      return;
    }

    showMessage(
      "magstarInventoryMessage",
      `Uploading ${rows.length} inventory rows...`,
      ""
    );

    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "replaceMagstarInventory",
        rows
      })
    });

    const result = await response.json();

    if (!result.success) {
      showMessage(
        "magstarInventoryMessage",
        result.message || "Magstar inventory upload failed.",
        "error"
      );
      return;
    }

    showMessage(
      "magstarInventoryMessage",
      `Magstar inventory uploaded successfully. ${rows.length} rows imported.`,
      "success"
    );

    fileInput.value = "";

    await loadInventory();

    /*
     * Continue with the same B&H follow-up workflow
     * regardless of whether the main Magstar file was
     * Excel or XML.
     */
    if(storeContext.settings['Vendor Database'] && Array.isArray(result.missingVendorItems) && result.missingVendorItems.length){
      startVendorDatabasePrompt(result.missingVendorItems,result.vendorOptions||[],result.salesRepOptions||[]);
    }else{
      if(result.vendorDatabaseWarning)showMessage('magstarInventoryMessage',result.vendorDatabaseWarning,'success');
      showMagstarBHModal();
    }

  } catch (error) {
    console.error(error);

    showMessage(
      "magstarInventoryMessage",
      error && error.message
        ? error.message
        : "There was an error processing the Magstar inventory file.",
      "error"
    );
  }
}

function showMagstarBHModal() {
  const modal = document.getElementById("magstarBHModal");
  const fileInput = document.getElementById("magstarBHFile");
  const message = document.getElementById("magstarBHMessage");
  const uploadBtn = document.getElementById("uploadMagstarBHBtn");

  if (!modal) {
    throw new Error("Magstar B&H upload window is missing from employee.html.");
  }

  if (fileInput) fileInput.value = "";

  if (message) {
    message.textContent = "";
    message.className = "message";
  }

  if (uploadBtn) {
    uploadBtn.disabled = false;
    uploadBtn.textContent = "Upload B&H Report";
  }

  modal.classList.add("show");
  modal.setAttribute("aria-hidden", "false");
}

function closeMagstarBHModal() {
  const modal = document.getElementById("magstarBHModal");

  if (!modal) return;

  modal.classList.remove("show");
  modal.setAttribute("aria-hidden", "true");
}

async function uploadMagstarBHReport() {
  const fileInput = document.getElementById("magstarBHFile");
  const uploadBtn = document.getElementById("uploadMagstarBHBtn");
  const file = fileInput.files[0];

  if (!file) {
    showMessage(
      "magstarBHMessage",
      "Please choose a Magstar B&H report first.",
      "error"
    );
    return;
  }

  if (currentUser.role !== "Manager") {
    showMessage(
      "magstarBHMessage",
      "Only managers can upload the Magstar B&H report.",
      "error"
    );
    return;
  }

  const fileName = String(file.name || "").toLowerCase();

  if (
    !fileName.endsWith(".xlsx") &&
    !fileName.endsWith(".xls") &&
    !fileName.endsWith(".xml")
  ) {
    showMessage(
      "magstarBHMessage",
      "Please upload a Magstar B&H .xlsx, .xls, or .xml file.",
      "error"
    );
    return;
  }

  uploadBtn.disabled = true;
  uploadBtn.textContent = "Uploading...";

  try {
    showMessage(
      "magstarBHMessage",
      "Reading Magstar B&H report...",
      ""
    );

    let sheetRows = [];

    if (fileName.endsWith(".xml")) {
      const xmlText = await file.text();
      sheetRows = getSpreadsheetXmlRows(xmlText);
    } else {
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: "array" });
      const worksheet =
        workbook.Sheets[workbook.SheetNames[0]];

      sheetRows = XLSX.utils.sheet_to_json(
        worksheet,
        {
          header: 1,
          range: 0, blankrows: true,
          defval: ""
        }
      );
    }

    const rows = buildMagstarBHRows(sheetRows);

    if (!rows.length) {
      showMessage(
        "magstarBHMessage",
        "No item rows were found in the Magstar B&H report.",
        "error"
      );
      uploadBtn.disabled = false;
      uploadBtn.textContent = "Upload B&H Report";
      return;
    }

    showMessage(
      "magstarBHMessage",
      `Matching ${rows.length} B&H item rows to Inventory...`,
      ""
    );

    const response = await storeFetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "updateMagstarBHQtyOnPO",
        rows
      })
    });

    const result = await response.json();

    if (!result.success) {
      showMessage(
        "magstarBHMessage",
        result.message ||
          "Could not update Qty On PO from the B&H report.",
        "error"
      );

      uploadBtn.disabled = false;
      uploadBtn.textContent = "Upload B&H Report";
      return;
    }

    await loadInventory();

    closeMagstarBHModal();

    showMessage(
      "magstarInventoryMessage",
      result.message ||
        "Magstar B&H report applied successfully.",
      "success"
    );

  } catch (error) {
    console.error(error);

    showMessage(
      "magstarBHMessage",
      error && error.message
        ? error.message
        : "There was an error processing the Magstar B&H report.",
      "error"
    );

    uploadBtn.disabled = false;
    uploadBtn.textContent = "Upload B&H Report";
  }
}

