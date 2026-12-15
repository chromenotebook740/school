(() => {
  "use strict";

  const STORAGE_KEYS = {
    QUEUE: "nyps_forms_queue_v1",
    DRAFT: "nyps_forms_draft_v1"
  };

  const TEMPLATE_PATH = "./NYPS.pdf?v=3";

  /**
   * Exact vector coordinates (PDF points on NYPS.pdf 594.96 x 841.92 A4 portrait)
   * parsed directly from NYPS.pdf's content stream for Top Half (slot 0) and
   * Bottom Half (slot 1), placing text cleanly ~3.1pt above every dotted line.
   */
  const FORM_LAYOUTS = [
    // Slot 0: Top Half
    {
      rotateDeg: 0,
      fields: {
        name:          { x: 82,  y: 742.0, maxWidth: 462, fontSize: 10 },
        className:     { x: 83,  y: 719.5, maxWidth: 218, fontSize: 10 },
        gender:        { x: 356, y: 719.5, maxWidth: 188, fontSize: 10 },
        fatherName:    { x: 121, y: 697.0, maxWidth: 180, fontSize: 10 },
        fatherPhone:   { x: 367, y: 697.0, maxWidth: 177, fontSize: 10 },
        fatherQual:    { x: 161, y: 674.5, maxWidth: 140, fontSize: 10 },
        fatherOcc:     { x: 373, y: 674.5, maxWidth: 171, fontSize: 10 },
        motherName:    { x: 124, y: 652.0, maxWidth: 177, fontSize: 10 },
        motherPhone:   { x: 367, y: 652.0, maxWidth: 177, fontSize: 10 },
        motherQual:    { x: 161, y: 628.7, maxWidth: 140, fontSize: 10 },
        motherOcc:     { x: 373, y: 628.7, maxWidth: 171, fontSize: 10 },
        address:       { x: 95,  y: 606.2, maxWidth: 449, fontSize: 10 },
        currentSchool: { x: 165, y: 583.7, maxWidth: 379, fontSize: 10 }
      },
      expectations: {
        singleLine: { x: 50, y: 539.4, maxWidth: 494, fontSize: 9.5 },
        twoLines:   { x1: 50, y1: 539.4, maxWidth1: 494, x2: 50, y2: 523.6, maxWidth2: 494, fontSize: 9.5 }
      },
      remarks: {
        singleLine: { x: 98, y: 504.9, maxWidth: 446, fontSize: 9.5 },
        twoLines:   { x1: 98, y1: 504.9, maxWidth1: 446, x2: 50, y2: 483.1, maxWidth2: 494, fontSize: 9.5 }
      }
    },
    // Slot 1: Bottom Half
    {
      rotateDeg: 0,
      fields: {
        name:          { x: 82,  y: 299.5, maxWidth: 462, fontSize: 10 },
        className:     { x: 83,  y: 277.0, maxWidth: 218, fontSize: 10 },
        gender:        { x: 356, y: 277.0, maxWidth: 188, fontSize: 10 },
        fatherName:    { x: 121, y: 254.5, maxWidth: 180, fontSize: 10 },
        fatherPhone:   { x: 367, y: 254.5, maxWidth: 177, fontSize: 10 },
        fatherQual:    { x: 161, y: 231.2, maxWidth: 140, fontSize: 10 },
        fatherOcc:     { x: 373, y: 231.2, maxWidth: 171, fontSize: 10 },
        motherName:    { x: 124, y: 208.7, maxWidth: 177, fontSize: 10 },
        motherPhone:   { x: 367, y: 208.7, maxWidth: 177, fontSize: 10 },
        motherQual:    { x: 161, y: 186.2, maxWidth: 140, fontSize: 10 },
        motherOcc:     { x: 373, y: 186.2, maxWidth: 171, fontSize: 10 },
        address:       { x: 95,  y: 163.7, maxWidth: 449, fontSize: 10 },
        currentSchool: { x: 165, y: 141.2, maxWidth: 379, fontSize: 10 }
      },
      expectations: {
        singleLine: { x: 50, y: 96.2, maxWidth: 494, fontSize: 9.5 },
        twoLines:   { x1: 50, y1: 96.2, maxWidth1: 494, x2: 50, y2: 81.2, maxWidth2: 494, fontSize: 9.5 }
      },
      remarks: {
        singleLine: { x: 98, y: 61.7, maxWidth: 446, fontSize: 9.5 },
        twoLines:   { x1: 98, y1: 61.7, maxWidth1: 446, x2: 50, y2: 40.7, maxWidth2: 494, fontSize: 9.5 }
      }
    }
  ];

  let queue = loadStorage(STORAGE_KEYS.QUEUE, []);
  if (!Array.isArray(queue)) queue = [];

  let editingIndex = null;
  let cachedTemplateBytes = null;
  let activePrintIframe = null;
  let toastTimer = null;

  const form = document.getElementById("surveyForm");
  const nameInput = document.getElementById("name");
  const nameError = document.getElementById("nameError");
  const classInput = document.getElementById("className");
  const fatherNameInput = document.getElementById("fatherName");
  const fatherPhoneInput = document.getElementById("fatherPhone");
  const fatherQualInput = document.getElementById("fatherQual");
  const fatherOccInput = document.getElementById("fatherOcc");
  const motherNameInput = document.getElementById("motherName");
  const motherPhoneInput = document.getElementById("motherPhone");
  const motherQualInput = document.getElementById("motherQual");
  const motherOccInput = document.getElementById("motherOcc");
  const addressInput = document.getElementById("address");
  const currentSchoolInput = document.getElementById("currentSchool");
  const expectationsInput = document.getElementById("expectations");
  const remarksInput = document.getElementById("remarks");

  const formCounter = document.getElementById("formCounter");
  const saveBtn = document.getElementById("saveBtn");
  const cancelEditBtn = document.getElementById("cancelEditBtn");
  const savedSection = document.getElementById("savedSection");
  const savedHeading = document.getElementById("savedHeading");
  const pageSummary = document.getElementById("pageSummary");
  const savedList = document.getElementById("savedList");
  const downloadPdfBtn = document.getElementById("downloadPdfBtn");
  const printPdfBtn = document.getElementById("printPdfBtn");
  const toastEl = document.getElementById("toast");

  function loadStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota or private-mode restrictions
    }
  }

  function removeStorage(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore
    }
  }

  function getSelectedGender() {
    const checked = form.querySelector('input[name="gender"]:checked');
    return checked ? checked.value : "";
  }

  function setSelectedGender(val) {
    form.querySelectorAll('input[name="gender"]').forEach((radio) => {
      radio.checked = radio.value === val;
    });
  }

  function readFormValues() {
    return {
      name: nameInput.value.trim(),
      className: classInput.value.trim(),
      gender: getSelectedGender(),
      fatherName: fatherNameInput.value.trim(),
      fatherPhone: fatherPhoneInput.value.trim(),
      fatherQual: fatherQualInput.value.trim(),
      fatherOcc: fatherOccInput.value.trim(),
      motherName: motherNameInput.value.trim(),
      motherPhone: motherPhoneInput.value.trim(),
      motherQual: motherQualInput.value.trim(),
      motherOcc: motherOccInput.value.trim(),
      address: addressInput.value.trim(),
      currentSchool: currentSchoolInput.value.trim(),
      expectations: expectationsInput.value.trim(),
      remarks: remarksInput.value.trim()
    };
  }

  function populateForm(data) {
    const d = data || {};
    nameInput.value = d.name || "";
    classInput.value = d.className || "";
    setSelectedGender(d.gender || "");
    fatherNameInput.value = d.fatherName || "";
    fatherPhoneInput.value = d.fatherPhone || "";
    fatherQualInput.value = d.fatherQual || "";
    fatherOccInput.value = d.fatherOcc || "";
    motherNameInput.value = d.motherName || "";
    motherPhoneInput.value = d.motherPhone || "";
    motherQualInput.value = d.motherQual || "";
    motherOccInput.value = d.motherOcc || "";
    addressInput.value = d.address || "";
    currentSchoolInput.value = d.currentSchool || "";
    expectationsInput.value = d.expectations || "";
    remarksInput.value = d.remarks || "";
    clearNameValidation();
  }

  function clearNameValidation() {
    nameInput.classList.remove("invalid");
    nameError.hidden = true;
  }

  function saveDraft() {
    if (editingIndex !== null) return;
    saveStorage(STORAGE_KEYS.DRAFT, readFormValues());
  }

  function restoreDraft() {
    const draft = loadStorage(STORAGE_KEYS.DRAFT, null);
    if (draft && typeof draft === "object") {
      populateForm(draft);
    }
  }

  function renderUI() {
    const count = queue.length;
    const totalPages = Math.ceil(count / 2);

    if (editingIndex !== null) {
      const editPage = Math.floor(editingIndex / 2) + 1;
      const editSlot = (editingIndex % 2) + 1;
      formCounter.textContent = editPage === 1 ? `Form ${editSlot} of 2` : `Page ${editPage}: Form ${editSlot} of 2`;
      formCounter.classList.remove("ready");
      saveBtn.textContent = "Update Form";
      cancelEditBtn.hidden = false;
    } else {
      cancelEditBtn.hidden = true;
      saveBtn.textContent = "Add / Save Form";

      if (count === 0) {
        formCounter.textContent = "Form 1 of 2";
        formCounter.classList.remove("ready");
      } else if (count === 1) {
        formCounter.textContent = "Form 2 of 2";
        formCounter.classList.remove("ready");
      } else if (count === 2) {
        formCounter.textContent = "Form 2 of 2 Saved";
        formCounter.classList.add("ready");
      } else if (count % 2 === 1) {
        formCounter.textContent = `Page ${totalPages}: Form 2 of 2`;
        formCounter.classList.remove("ready");
      } else {
        formCounter.textContent = `Page ${totalPages}: 2 of 2 Saved`;
        formCounter.classList.add("ready");
      }
    }

    downloadPdfBtn.disabled = count === 0;
    printPdfBtn.disabled = count === 0;

    if (count === 0) {
      savedSection.hidden = true;
      savedList.innerHTML = "";
      return;
    }

    savedSection.hidden = false;
    savedHeading.textContent = `Saved Forms (${count})`;
    pageSummary.textContent = `${totalPages} A4 ${totalPages === 1 ? "Page" : "Pages"}`;

    savedList.innerHTML = "";
    queue.forEach((entry, idx) => {
      const pageNum = Math.floor(idx / 2) + 1;
      const posText = idx % 2 === 0 ? "Top Half" : "Bottom Half";

      const item = document.createElement("div");
      item.className = "saved-item";

      const info = document.createElement("div");
      info.className = "saved-item-info";

      const badge = document.createElement("span");
      badge.className = "saved-slot";
      badge.textContent = `Page ${pageNum} • ${posText}`;

      const nameEl = document.createElement("p");
      nameEl.className = "saved-name";
      nameEl.textContent = entry.name || "(Unnamed)";

      const subParts = [
        entry.className ? `Class ${entry.className}` : "",
        entry.gender || "",
        entry.fatherName || "",
        entry.fatherPhone || entry.motherPhone || ""
      ].filter(Boolean);

      const metaEl = document.createElement("p");
      metaEl.className = "saved-meta";
      metaEl.textContent = subParts.join(" • ") || "Saved entry";

      info.appendChild(badge);
      info.appendChild(nameEl);
      info.appendChild(metaEl);

      const actions = document.createElement("div");
      actions.className = "saved-item-actions";

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn-sm edit";
      editBtn.textContent = "Edit";
      editBtn.addEventListener("click", () => startEdit(idx));

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "btn-sm remove";
      removeBtn.textContent = "Remove";
      removeBtn.addEventListener("click", () => removeEntry(idx));

      actions.appendChild(editBtn);
      actions.appendChild(removeBtn);

      item.appendChild(info);
      item.appendChild(actions);
      savedList.appendChild(item);
    });
  }

  function handleSaveSubmit(e) {
    e.preventDefault();
    const entry = readFormValues();

    if (!entry.name) {
      nameInput.classList.add("invalid");
      nameError.hidden = false;
      nameInput.focus();
      nameInput.scrollIntoView({ behavior: "smooth", block: "center" });
      showToast("Please enter Name.", "error");
      return;
    }

    if (editingIndex !== null) {
      queue[editingIndex] = entry;
      editingIndex = null;
      saveStorage(STORAGE_KEYS.QUEUE, queue);
      removeStorage(STORAGE_KEYS.DRAFT);
      populateForm({});
      renderUI();
      showToast(`Updated ${entry.name}.`, "success");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    queue.push(entry);
    saveStorage(STORAGE_KEYS.QUEUE, queue);
    removeStorage(STORAGE_KEYS.DRAFT);
    populateForm({});
    renderUI();

    const slotText = queue.length % 2 === 1 ? "Top Half" : "Bottom Half";
    const pageNum = Math.ceil(queue.length / 2);
    showToast(`Saved ${entry.name} (Page ${pageNum} • ${slotText}).`, "success");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function startEdit(idx) {
    const entry = queue[idx];
    if (!entry) return;
    editingIndex = idx;
    populateForm(entry);
    renderUI();
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => nameInput.focus(), 180);
  }

  function cancelEdit() {
    editingIndex = null;
    populateForm({});
    restoreDraft();
    renderUI();
  }

  function removeEntry(idx) {
    const removed = queue[idx];
    if (!removed) return;
    queue.splice(idx, 1);

    if (editingIndex !== null) {
      if (editingIndex === idx) {
        editingIndex = null;
        populateForm({});
        restoreDraft();
      } else if (editingIndex > idx) {
        editingIndex -= 1;
      }
    }

    saveStorage(STORAGE_KEYS.QUEUE, queue);
    renderUI();
    showToast(`Removed ${removed.name || "entry"}.`);
  }

  async function ensurePdfLib() {
    if (window.PDFLib) return window.PDFLib;
    await new Promise((resolve, reject) => {
      const fallback = document.createElement("script");
      fallback.src = "https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js";
      fallback.onload = () => (window.PDFLib ? resolve() : reject(new Error("PDFLib failed to load.")));
      fallback.onerror = () => reject(new Error("Could not load pdf-lib from CDN."));
      document.head.appendChild(fallback);
    });
    return window.PDFLib;
  }

  async function loadTemplateBytes() {
    if (cachedTemplateBytes) return cachedTemplateBytes;
    const res = await fetch(TEMPLATE_PATH, { cache: "no-cache" });
    if (!res.ok) {
      throw new Error(`Could not load NYPS.pdf (${res.status}).`);
    }
    cachedTemplateBytes = await res.arrayBuffer();
    return cachedTemplateBytes;
  }

  function sanitizeForWinAnsi(value) {
    if (!value) return "";
    return String(value)
      .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
      .replace(/[\u201C\u201D\u201E\u201F]/g, "\"")
      .replace(/[\u2013\u2014\u2212]/g, "-")
      .replace(/\u2026/g, "...")
      .replace(/\u00A0/g, " ")
      .replace(/[^\x20-\x7E\xA0-\xFF\r\n]/g, "");
  }

  function truncateToWidth(text, font, fontSize, maxWidth) {
    if (!text) return "";
    if (font.widthOfTextAtSize(text, fontSize) <= maxWidth) return text;
    const ellipsis = "...";
    let trimmed = text.trimEnd();
    while (trimmed.length > 0 && font.widthOfTextAtSize(trimmed + ellipsis, fontSize) > maxWidth) {
      trimmed = trimmed.slice(0, -1);
    }
    return trimmed ? trimmed.trimEnd() + ellipsis : "";
  }

  function drawFittedSingleLine(page, text, spec, defaultRotateDeg, font, color) {
    const clean = sanitizeForWinAnsi(text).replace(/\s+/g, " ").trim();
    if (!clean) return;

    const { degrees } = window.PDFLib;
    let size = spec.fontSize;
    while (size > 7.0 && font.widthOfTextAtSize(clean, size) > spec.maxWidth) {
      size -= 0.5;
    }

    const finalText = truncateToWidth(clean, font, size, spec.maxWidth);
    const angle = typeof spec.rotateDeg === "number" ? spec.rotateDeg : defaultRotateDeg;

    page.drawText(finalText, {
      x: spec.x,
      y: spec.y,
      size,
      font,
      color,
      rotate: degrees(angle)
    });
  }

  function wrapParagraphs(rawText, font, fontSize, maxWidths) {
    const clean = sanitizeForWinAnsi(rawText);
    if (!clean.trim()) return [];

    const paragraphs = clean.split(/\r?\n/).map((p) => p.trim()).filter(Boolean);
    const lines = [];

    for (const para of paragraphs) {
      const words = para.split(/\s+/);
      let currentLine = "";

      for (const word of words) {
        const limit = maxWidths[Math.min(lines.length, maxWidths.length - 1)];
        const candidate = currentLine ? `${currentLine} ${word}` : word;

        if (font.widthOfTextAtSize(candidate, fontSize) <= limit) {
          currentLine = candidate;
        } else if (!currentLine) {
          let chunk = "";
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, fontSize) <= limit) {
              chunk += ch;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          currentLine = chunk;
        } else {
          lines.push(currentLine);
          currentLine = word;
        }
      }

      if (currentLine) lines.push(currentLine);
    }

    return lines;
  }

  function drawTwoLineField(page, text, specGroup, defaultRotateDeg, font, color) {
    const clean = sanitizeForWinAnsi(text).trim();
    if (!clean) return;

    const { degrees } = window.PDFLib;
    const single = specGroup.singleLine;
    const two = specGroup.twoLines;
    const hasManualNewline = /\r?\n/.test(clean);

    if (!hasManualNewline && font.widthOfTextAtSize(clean, single.fontSize) <= single.maxWidth) {
      const angle = typeof single.rotateDeg === "number" ? single.rotateDeg : defaultRotateDeg;
      page.drawText(clean, {
        x: single.x,
        y: single.y,
        size: single.fontSize,
        font,
        color,
        rotate: degrees(angle)
      });
      return;
    }

    let wrapped = wrapParagraphs(clean, font, two.fontSize, [two.maxWidth1, two.maxWidth2]);
    let usedFontSize = two.fontSize;

    if (wrapped.length > 2) {
      const smaller = Math.max(7.5, two.fontSize - 1.0);
      const retry = wrapParagraphs(clean, font, smaller, [two.maxWidth1, two.maxWidth2]);
      if (retry.length <= 2) {
        wrapped = retry;
        usedFontSize = smaller;
      }
    }

    const angle = typeof two.rotateDeg === "number" ? two.rotateDeg : defaultRotateDeg;

    if (wrapped.length === 1) {
      page.drawText(wrapped[0], {
        x: single.x,
        y: single.y,
        size: single.fontSize,
        font,
        color,
        rotate: degrees(angle)
      });
      return;
    }

    const line1 = wrapped[0];
    const line2 = truncateToWidth(wrapped.slice(1).join(" "), font, usedFontSize, two.maxWidth2);

    if (line1) {
      page.drawText(line1, {
        x: two.x1,
        y: two.y1,
        size: usedFontSize,
        font,
        color,
        rotate: degrees(angle)
      });
    }

    if (line2) {
      page.drawText(line2, {
        x: two.x2,
        y: two.y2,
        size: usedFontSize,
        font,
        color,
        rotate: degrees(angle)
      });
    }
  }

  function drawStudentIntoSlot(page, student, slotIndex, font, color) {
    const layout = FORM_LAYOUTS[slotIndex];
    for (const key of Object.keys(layout.fields)) {
      if (student[key]) {
        drawFittedSingleLine(page, student[key], layout.fields[key], layout.rotateDeg, font, color);
      }
    }
    if (student.expectations) {
      drawTwoLineField(page, student.expectations, layout.expectations, layout.rotateDeg, font, color);
    }
    if (student.remarks) {
      drawTwoLineField(page, student.remarks, layout.remarks, layout.rotateDeg, font, color);
    }
  }

  async function buildFilledPdfBytes() {
    const PDFLib = await ensurePdfLib();
    const { PDFDocument, StandardFonts, rgb } = PDFLib;

    const templateBytes = await loadTemplateBytes();
    const templateDoc = await PDFDocument.load(templateBytes);
    const outDoc = await PDFDocument.create();

    const pageCount = Math.ceil(queue.length / 2);
    const copiedPages = await outDoc.copyPages(templateDoc, Array(pageCount).fill(0));
    copiedPages.forEach((p) => outDoc.addPage(p));

    const font = await outDoc.embedFont(StandardFonts.Helvetica);
    const inkColor = rgb(0.05, 0.14, 0.42);

    const pages = outDoc.getPages();
    queue.forEach((student, idx) => {
      const pageIndex = Math.floor(idx / 2);
      const slotIndex = idx % 2;
      drawStudentIntoSlot(pages[pageIndex], student, slotIndex, font, inkColor);
    });

    outDoc.setTitle("NEW YASHODA PUBLIC SCHOOL, HISAR - SURVEY FORM");
    return await outDoc.save();
  }

  function setExportBusy(busy) {
    downloadPdfBtn.disabled = busy || queue.length === 0;
    printPdfBtn.disabled = busy || queue.length === 0;
  }

  async function handleDownloadPdf() {
    if (queue.length === 0) return;
    setExportBusy(true);
    try {
      const pdfBytes = await buildFilledPdfBytes();
      const blob = new Blob([pdfBytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = url;
      link.download = "NYPS_Survey_Filled.pdf";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setTimeout(() => URL.revokeObjectURL(url), 60000);
      showToast("Downloaded NYPS_Survey_Filled.pdf", "success");
    } catch (err) {
      console.error(err);
      showToast(err.message || "Failed to generate PDF.", "error");
    } finally {
      setExportBusy(false);
    }
  }

  async function handlePrintPdf() {
    if (queue.length === 0) return;
    setExportBusy(true);
    try {
      const pdfBytes = await buildFilledPdfBytes();
      const blob = new Blob([pdfBytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);

      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      if (isMobile) {
        const win = window.open(url, "_blank", "noopener");
        if (!win) {
          const link = document.createElement("a");
          link.href = url;
          link.download = "NYPS_Survey_Filled.pdf";
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          showToast("Popup blocked — downloaded PDF instead.");
        } else {
          showToast("PDF opened — tap Print in your browser.", "success");
        }
        setTimeout(() => URL.revokeObjectURL(url), 120000);
        return;
      }

      if (activePrintIframe && activePrintIframe.parentNode) {
        activePrintIframe.parentNode.removeChild(activePrintIframe);
      }

      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "1px";
      iframe.style.height = "1px";
      iframe.style.border = "0";
      iframe.style.opacity = "0";
      iframe.setAttribute("aria-hidden", "true");
      activePrintIframe = iframe;

      iframe.onload = () => {
        setTimeout(() => {
          try {
            iframe.contentWindow.focus();
            iframe.contentWindow.print();
          } catch {
            window.open(url, "_blank", "noopener");
          }
        }, 250);
      };

      iframe.src = url;
      document.body.appendChild(iframe);
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (err) {
      console.error(err);
      showToast(err.message || "Failed to print PDF.", "error");
    } finally {
      setExportBusy(false);
    }
  }

  function showToast(message, type = "info") {
    toastEl.textContent = message;
    toastEl.className = `toast ${type === "error" ? "error" : type === "success" ? "success" : ""}`.trim();
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 3000);
  }

  form.addEventListener("submit", handleSaveSubmit);
  form.addEventListener("input", (e) => {
    if (e.target === nameInput) clearNameValidation();
    saveDraft();
  });
  form.addEventListener("change", saveDraft);

  cancelEditBtn.addEventListener("click", cancelEdit);
  downloadPdfBtn.addEventListener("click", handleDownloadPdf);
  printPdfBtn.addEventListener("click", handlePrintPdf);

  restoreDraft();
  renderUI();
})();
