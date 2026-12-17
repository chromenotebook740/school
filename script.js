(() => {
  "use strict";

  const STORAGE_KEYS = {
    QUEUE: "nyps_portal_queue_v2",
    DRAFT: "nyps_portal_draft_v2",
    GITHUB_CONFIG: "nyps_github_config_v1",
    GITHUB_PENDING: "nyps_github_pending_v1"
  };

  const TEMPLATE_PATH = "./NYPS.pdf?v=5";
  const ARCHIVE_TXT_PATH = "records/NYPS_Permanent_Records.txt";

  /**
   * Exact vector coordinates (PDF points on NYPS.pdf 594.96 x 841.92 A4 portrait)
   * calibrated directly from NYPS.pdf's content stream for Top Half (slot 0) and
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

  // State
  let queue = loadStorage(STORAGE_KEYS.QUEUE, []);
  if (!Array.isArray(queue)) queue = [];

  let pendingArchive = loadStorage(STORAGE_KEYS.GITHUB_PENDING, []);
  if (!Array.isArray(pendingArchive)) pendingArchive = [];

  let githubConfig = loadStorage(STORAGE_KEYS.GITHUB_CONFIG, {
    owner: "",
    repo: "",
    branch: "main",
    token: ""
  });

  let editingIndex = null;
  let isSubmitting = false;
  let isSyncing = false;
  let activeSyncPromise = null;
  let lastSyncResult = null; // "ok" | "error" | null
  let cachedTemplateBytes = null;
  let activePrintIframe = null;
  let toastTimer = null;

  // DOM Elements
  const form = document.getElementById("surveyForm");
  const nameInput = document.getElementById("name");
  const classInput = document.getElementById("className");
  const genderGroup = form.querySelector(".gender-radios");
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

  const errorName = document.getElementById("errorName");
  const errorClassName = document.getElementById("errorClassName");
  const errorGender = document.getElementById("errorGender");
  const errorFatherName = document.getElementById("errorFatherName");
  const errorFatherPhone = document.getElementById("errorFatherPhone");
  const errorMotherPhone = document.getElementById("errorMotherPhone");

  const expectationsFit = document.getElementById("expectationsFit");
  const expectationsLen = document.getElementById("expectationsLen");
  const remarksFit = document.getElementById("remarksFit");
  const remarksLen = document.getElementById("remarksLen");

  const queueStatusPill = document.getElementById("queueStatusPill");
  const formSectionTitle = document.getElementById("formSectionTitle");
  const slotHint = document.getElementById("slotHint");
  const saveBtn = document.getElementById("saveBtn");
  const cancelEditBtn = document.getElementById("cancelEditBtn");

  const queueSection = document.getElementById("queueSection");
  const queueCountText = document.getElementById("queueCountText");
  const queuePagesSummary = document.getElementById("queuePagesSummary");
  const clearQueueBtn = document.getElementById("clearQueueBtn");
  const savedList = document.getElementById("savedList");

  const downloadPdfBtn = document.getElementById("downloadPdfBtn");
  const printPdfBtn = document.getElementById("printPdfBtn");
  const archivePdfBtn = document.getElementById("archivePdfBtn");
  const pdfArchiveStatus = document.getElementById("pdfArchiveStatus");

  const githubSyncBadge = document.getElementById("githubSyncBadge");
  const retrySyncBtn = document.getElementById("retrySyncBtn");
  const toggleAdminBtn = document.getElementById("toggleAdminBtn");
  const adminSettingsPanel = document.getElementById("adminSettingsPanel");
  const ghOwnerInput = document.getElementById("ghOwner");
  const ghRepoInput = document.getElementById("ghRepo");
  const ghBranchInput = document.getElementById("ghBranch");
  const ghTokenInput = document.getElementById("ghToken");
  const toggleTokenVisBtn = document.getElementById("toggleTokenVisBtn");
  const testGithubBtn = document.getElementById("testGithubBtn");
  const saveGithubBtn = document.getElementById("saveGithubBtn");
  const adminConfigMsg = document.getElementById("adminConfigMsg");

  const toastEl = document.getElementById("toast");

  // ---------- Storage ----------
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

  // ---------- UTF-8 Safe Base64 Helpers ----------
  function uint8ToBase64(bytes) {
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function textToBase64(text) {
    return uint8ToBase64(new TextEncoder().encode(text));
  }

  function base64ToText(b64) {
    const clean = String(b64 || "").replace(/\s+/g, "");
    if (!clean) return "";
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }

  // ---------- Strict Phone Sanitization & Validation ----------
  function extractTenDigits(raw, isPaste) {
    let text = String(raw || "");
    if (isPaste) {
      // Strip common Indian +91 / 0091 country code prefixes before truncating to 10 digits
      text = text.replace(/^\s*(?:\+91|0091)[\s\-()]*/, "");
      const digitsOnly = text.replace(/\D/g, "");
      if (digitsOnly.length === 12 && digitsOnly.startsWith("91")) {
        return digitsOnly.slice(2, 12);
      }
      if (digitsOnly.length === 11 && digitsOnly.startsWith("0")) {
        return digitsOnly.slice(1, 11);
      }
      return digitsOnly.slice(0, 10);
    }
    return text.replace(/\D/g, "").slice(0, 10);
  }

  function bindStrictPhoneInput(input, errorEl) {
    input.addEventListener("input", () => {
      const start = input.selectionStart;
      const before = input.value;
      const cleaned = extractTenDigits(before, false);
      if (before !== cleaned) {
        input.value = cleaned;
        if (typeof start === "number") {
          const removedBeforeCaret = before.slice(0, start).replace(/\d/g, "").length;
          const nextPos = Math.max(0, Math.min(cleaned.length, start - removedBeforeCaret));
          try {
            input.setSelectionRange(nextPos, nextPos);
          } catch {
            // Ignore selection errors on unsupported inputs
          }
        }
      }
      if (cleaned.length === 0 || cleaned.length === 10) {
        setFieldError(input, errorEl, "");
      }
      saveDraft();
    });

    input.addEventListener("paste", (e) => {
      const clip = (e.clipboardData || window.clipboardData)?.getData("text");
      if (typeof clip !== "string") return;
      e.preventDefault();
      const cleaned = extractTenDigits(clip, true);
      input.value = cleaned;
      if (cleaned.length === 0 || cleaned.length === 10) {
        setFieldError(input, errorEl, "");
      }
      saveDraft();
    });
  }

  function setFieldError(control, errorEl, msg) {
    if (msg) {
      control.classList.add("is-invalid");
      errorEl.textContent = msg;
      errorEl.hidden = false;
    } else {
      control.classList.remove("is-invalid");
      errorEl.textContent = "";
      errorEl.hidden = true;
    }
  }

  function clearAllErrors() {
    setFieldError(nameInput, errorName, "");
    setFieldError(classInput, errorClassName, "");
    setFieldError(genderGroup, errorGender, "");
    setFieldError(fatherNameInput, errorFatherName, "");
    setFieldError(fatherPhoneInput, errorFatherPhone, "");
    setFieldError(motherPhoneInput, errorMotherPhone, "");
  }

  function normalizeSingleLine(val) {
    return String(val || "").replace(/\s+/g, " ").trim();
  }

  function normalizeMultiline(val) {
    return String(val || "")
      .split(/\r?\n/)
      .map((line) => line.replace(/[ \t]+/g, " ").trim())
      .join("\n")
      .trim();
  }

  function getSelectedGender() {
    const checked = form.querySelector('input[name="gender"]:checked');
    return checked ? checked.value : "";
  }

  function setSelectedGender(val) {
    form.querySelectorAll('input[name="gender"]').forEach((r) => {
      r.checked = r.value === val;
    });
  }

  function readFormValues() {
    return {
      name: normalizeSingleLine(nameInput.value),
      className: normalizeSingleLine(classInput.value),
      gender: getSelectedGender(),
      fatherName: normalizeSingleLine(fatherNameInput.value),
      fatherPhone: extractTenDigits(fatherPhoneInput.value, false),
      fatherQual: normalizeSingleLine(fatherQualInput.value),
      fatherOcc: normalizeSingleLine(fatherOccInput.value),
      motherName: normalizeSingleLine(motherNameInput.value),
      motherPhone: extractTenDigits(motherPhoneInput.value, false),
      motherQual: normalizeSingleLine(motherQualInput.value),
      motherOcc: normalizeSingleLine(motherOccInput.value),
      address: normalizeSingleLine(addressInput.value),
      currentSchool: normalizeSingleLine(currentSchoolInput.value),
      expectations: normalizeMultiline(expectationsInput.value),
      remarks: normalizeMultiline(remarksInput.value)
    };
  }

  function populateForm(data) {
    const d = data || {};
    nameInput.value = d.name || "";
    classInput.value = d.className || "";
    setSelectedGender(d.gender || "");
    fatherNameInput.value = d.fatherName || "";
    fatherPhoneInput.value = extractTenDigits(d.fatherPhone || "", false);
    fatherQualInput.value = d.fatherQual || "";
    fatherOccInput.value = d.fatherOcc || "";
    motherNameInput.value = d.motherName || "";
    motherPhoneInput.value = extractTenDigits(d.motherPhone || "", false);
    motherQualInput.value = d.motherQual || "";
    motherOccInput.value = d.motherOcc || "";
    addressInput.value = d.address || "";
    currentSchoolInput.value = d.currentSchool || "";
    expectationsInput.value = d.expectations || "";
    remarksInput.value = d.remarks || "";
    clearAllErrors();
    updateMultilineCounters();
  }

  function validateForm(entry) {
    clearAllErrors();
    let firstInvalidTarget = null;

    if (!entry.name) {
      setFieldError(nameInput, errorName, "Please enter the student's name.");
      firstInvalidTarget = firstInvalidTarget || nameInput;
    }

    if (!entry.className) {
      setFieldError(classInput, errorClassName, "Please enter the student's class.");
      firstInvalidTarget = firstInvalidTarget || classInput;
    }

    if (entry.gender !== "F" && entry.gender !== "M") {
      setFieldError(genderGroup, errorGender, "Please select gender (F or M).");
      firstInvalidTarget = firstInvalidTarget || form.querySelector('input[name="gender"]');
    }

    if (!entry.fatherName) {
      setFieldError(fatherNameInput, errorFatherName, "Please enter father's name.");
      firstInvalidTarget = firstInvalidTarget || fatherNameInput;
    }

    if (entry.fatherPhone && !/^\d{10}$/.test(entry.fatherPhone)) {
      setFieldError(fatherPhoneInput, errorFatherPhone, "Please enter a valid 10-digit mobile number");
      firstInvalidTarget = firstInvalidTarget || fatherPhoneInput;
    }

    if (entry.motherPhone && !/^\d{10}$/.test(entry.motherPhone)) {
      setFieldError(motherPhoneInput, errorMotherPhone, "Please enter a valid 10-digit mobile number");
      firstInvalidTarget = firstInvalidTarget || motherPhoneInput;
    }

    if (firstInvalidTarget) {
      firstInvalidTarget.focus();
      firstInvalidTarget.scrollIntoView({ behavior: "smooth", block: "center" });
      return false;
    }

    return true;
  }

  function updateMultilineCounters() {
    updateLineFit(expectationsInput.value, expectationsLen, expectationsFit, 200, 90);
    updateLineFit(remarksInput.value, remarksLen, remarksFit, 190, 84);
  }

  function updateLineFit(val, lenEl, fitEl, maxChars, charsPerLine) {
    const len = val.length;
    lenEl.textContent = `${len} / ${maxChars}`;
    const segments = val.split(/\r?\n/);
    let lines = 0;
    for (const seg of segments) {
      lines += Math.max(1, Math.ceil(seg.length / charsPerLine));
    }

    if (!val.trim()) {
      fitEl.textContent = "Fits inside printed 2-line box";
      fitEl.classList.remove("warn");
    } else if (lines <= 2 && len <= maxChars) {
      fitEl.textContent = lines === 1 ? "Fits on Line 1 of 2" : "Fits cleanly across 2 lines";
      fitEl.classList.remove("warn");
    } else {
      fitEl.textContent = "Text exceeds 2 printed lines — excess will be trimmed";
      fitEl.classList.add("warn");
    }
  }

  function saveDraft() {
    if (editingIndex !== null) return;
    saveStorage(STORAGE_KEYS.DRAFT, readFormValues());
  }

  function restoreDraft() {
    const draft = loadStorage(STORAGE_KEYS.DRAFT, null);
    if (draft && typeof draft === "object") {
      populateForm(draft);
    } else {
      updateMultilineCounters();
    }
  }

  // ---------- UI Rendering ----------
  function renderQueueUI() {
    const count = queue.length;
    const totalPages = Math.ceil(count / 2);

    if (count === 0) {
      queueStatusPill.textContent = "A4 Sheet Queue: 0 / 2";
      queueStatusPill.classList.remove("ready");
    } else if (count === 1) {
      queueStatusPill.textContent = "A4 Sheet Queue: 1 / 2";
      queueStatusPill.classList.remove("ready");
    } else if (count === 2) {
      queueStatusPill.textContent = "A4 Sheet Queue: 2 / 2";
      queueStatusPill.classList.add("ready");
    } else if (count % 2 === 1) {
      queueStatusPill.textContent = `A4 Sheet Queue: ${count} (Page ${totalPages}: 1 / 2)`;
      queueStatusPill.classList.remove("ready");
    } else {
      queueStatusPill.textContent = `A4 Sheet Queue: ${count} (${totalPages} Pages Ready)`;
      queueStatusPill.classList.add("ready");
    }

    if (editingIndex !== null) {
      const editPage = Math.floor(editingIndex / 2) + 1;
      const editSlot = editingIndex % 2 === 0 ? "Top Half" : "Bottom Half";
      formSectionTitle.textContent = `Edit Queue Entry #${editingIndex + 1}`;
      slotHint.textContent = `Editing: Page ${editPage} — ${editSlot}`;
      saveBtn.textContent = isSubmitting ? "Saving..." : "Update Queue Entry";
      cancelEditBtn.hidden = false;
    } else {
      const nextPage = Math.floor(count / 2) + 1;
      const nextSlot = count % 2 === 0 ? "Top Half" : "Bottom Half";
      formSectionTitle.textContent = "Student Survey Entry Form";
      slotHint.textContent = `Next A4 Slot: Page ${nextPage} — ${nextSlot}`;
      saveBtn.textContent = isSubmitting ? "Saving..." : "Save & Add to A4 Sheet";
      cancelEditBtn.hidden = true;
    }

    saveBtn.disabled = isSubmitting;
    downloadPdfBtn.disabled = count === 0;
    printPdfBtn.disabled = count === 0;
    archivePdfBtn.disabled = count === 0;

    if (count === 0) {
      queueSection.hidden = true;
      savedList.innerHTML = "";
      return;
    }

    queueSection.hidden = false;
    queueCountText.textContent = String(count);
    queuePagesSummary.textContent = `${totalPages} A4 ${totalPages === 1 ? "Page" : "Pages"}`;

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
      nameEl.textContent = entry.name;

      const metaParts = [
        entry.className ? `Class ${entry.className}` : "",
        entry.gender ? `Gender ${entry.gender}` : "",
        entry.fatherName ? `S/D/o ${entry.fatherName}` : "",
        entry.fatherPhone || entry.motherPhone || ""
      ].filter(Boolean);

      const metaEl = document.createElement("p");
      metaEl.className = "saved-meta";
      metaEl.textContent = metaParts.join(" • ");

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
      removeBtn.addEventListener("click", () => removeQueueEntry(idx));

      actions.appendChild(editBtn);
      actions.appendChild(removeBtn);

      item.appendChild(info);
      item.appendChild(actions);
      savedList.appendChild(item);
    });
  }

  function hasGithubConfig() {
    return Boolean(
      githubConfig.owner?.trim() &&
      githubConfig.repo?.trim() &&
      githubConfig.token?.trim()
    );
  }

  function renderGithubConfigInputs() {
    ghOwnerInput.value = githubConfig.owner || "";
    ghRepoInput.value = githubConfig.repo || "";
    ghBranchInput.value = githubConfig.branch || "main";
    ghTokenInput.value = githubConfig.token || "";
  }

  function renderSyncStatus() {
    const pendingCount = pendingArchive.length;

    if (isSyncing) {
      githubSyncBadge.className = "sync-badge pending";
      githubSyncBadge.textContent = "Syncing to GitHub...";
      retrySyncBtn.hidden = true;
      return;
    }

    if (pendingCount > 0) {
      githubSyncBadge.className = "sync-badge pending";
      githubSyncBadge.textContent = hasGithubConfig()
        ? `Saved locally — GitHub sync pending (${pendingCount})`
        : `Saved locally — GitHub sync pending (${pendingCount}, configure settings)`;
      retrySyncBtn.textContent = `Retry Sync (${pendingCount})`;
      retrySyncBtn.hidden = false;
      return;
    }

    retrySyncBtn.hidden = true;

    if (!hasGithubConfig()) {
      githubSyncBadge.className = "sync-badge neutral";
      githubSyncBadge.textContent = "GitHub backup not configured";
    } else if (lastSyncResult === "ok") {
      githubSyncBadge.className = "sync-badge success";
      githubSyncBadge.textContent = "Saved to GitHub ✓";
    } else if (lastSyncResult === "error") {
      githubSyncBadge.className = "sync-badge error";
      githubSyncBadge.textContent = "GitHub sync error — check settings";
    } else {
      githubSyncBadge.className = "sync-badge success";
      githubSyncBadge.textContent = "GitHub backup ready ✓";
    }
  }

  // ---------- GitHub Permanent Append-Only Archive ----------
  function formatRecordId(date) {
    const pad = (n, w = 2) => String(n).padStart(w, "0");
    const y = date.getFullYear();
    const m = pad(date.getMonth() + 1);
    const d = pad(date.getDate());
    const hh = pad(date.getHours());
    const mm = pad(date.getMinutes());
    const ss = pad(date.getSeconds());
    const rand = pad(Math.floor(Math.random() * 1000), 3);
    return `NYPS-${y}${m}${d}-${hh}${mm}${ss}-${rand}`;
  }

  function formatDisplayTimestamp(date) {
    try {
      return date.toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true
      });
    } catch {
      return date.toISOString();
    }
  }

  function buildArchiveRecordBlock(item) {
    const e = item.entry;
    const tag = item.type === "AMENDED" ? " [AMENDED ENTRY]" : "";
    const lines = [
      "========================================================================",
      `RECORD ID             : ${item.recordId}${tag}`,
      `SUBMITTED             : ${item.submittedDisplay}`,
      "------------------------------------------------------------------------",
      `1. Name               : ${e.name || "-"}`,
      `2. Class              : ${e.className || "-"}`,
      `3. Gender             : ${e.gender || "-"}`,
      `4. Father's Name      : ${e.fatherName || "-"}`,
      `5. Father's Phone No  : ${e.fatherPhone || "-"}`,
      `6. Father's Qual.     : ${e.fatherQual || "-"}`,
      `7. Father's Occup.    : ${e.fatherOcc || "-"}`,
      `8. Mother's Name      : ${e.motherName || "-"}`,
      `9. Mother's Phone No  : ${e.motherPhone || "-"}`,
      `10. Mother's Qual.    : ${e.motherQual || "-"}`,
      `11. Mother's Occup.   : ${e.motherOcc || "-"}`,
      `12. Address           : ${e.address || "-"}`,
      `13. Current School    : ${e.currentSchool || "-"}`,
      `14. Expectations      : ${(e.expectations || "-").replace(/\r?\n/g, " / ")}`,
      `15. Remarks           : ${(e.remarks || "-").replace(/\r?\n/g, " / ")}`,
      "========================================================================",
      ""
    ];
    return lines.join("\n");
  }

  function encodeGitHubPath(path) {
    return path.split("/").map(encodeURIComponent).join("/");
  }

  function githubHeaders(token, hasJsonBody = false) {
    const headers = {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28"
    };
    if (hasJsonBody) {
      headers["Content-Type"] = "application/json";
    }
    return headers;
  }

  async function fetchGitHubTextFile(owner, repo, branch, path, token) {
    const encodedPath = encodeGitHubPath(path);
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;
    const res = await fetch(url, {
      method: "GET",
      headers: githubHeaders(token, false),
      cache: "no-store"
    });

    if (res.status === 404) {
      return { exists: false, sha: null, text: "" };
    }

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.message || `GitHub read failed (${res.status})`);
    }

    const data = await res.json();
    let text = "";

    if (data.content) {
      text = base64ToText(data.content);
    } else if (data.sha) {
      // GitHub Contents API omits `content` when file size exceeds 1 MB; read full blob via Git Data API
      const blobUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs/${encodeURIComponent(data.sha)}`;
      const blobRes = await fetch(blobUrl, {
        method: "GET",
        headers: githubHeaders(token, false),
        cache: "no-store"
      });
      if (!blobRes.ok) {
        throw new Error(`GitHub blob read failed (${blobRes.status})`);
      }
      const blobData = await blobRes.json();
      text = base64ToText(blobData.content || "");
    }

    return { exists: true, sha: data.sha, text };
  }

  async function putGitHubFile({ owner, repo, branch, path, token, base64Content, message, sha }) {
    const encodedPath = encodeGitHubPath(path);
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`;
    const body = {
      message,
      content: base64Content,
      branch
    };
    if (sha) body.sha = sha;

    const res = await fetch(url, {
      method: "PUT",
      headers: githubHeaders(token, true),
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const err = new Error(errBody.message || `GitHub write failed (${res.status})`);
      err.status = res.status;
      throw err;
    }

    return await res.json();
  }

  function appendPendingRecordsToGitHub() {
    if (activeSyncPromise) {
      return activeSyncPromise.then(() => {
        if (pendingArchive.length > 0 && hasGithubConfig()) {
          return appendPendingRecordsToGitHub();
        }
        return pendingArchive.length === 0;
      });
    }

    activeSyncPromise = runAppendPendingSync().finally(() => {
      activeSyncPromise = null;
    });
    return activeSyncPromise;
  }

  async function runAppendPendingSync() {
    if (pendingArchive.length === 0) {
      renderSyncStatus();
      return true;
    }

    if (!hasGithubConfig()) {
      renderSyncStatus();
      return false;
    }

    const owner = githubConfig.owner.trim();
    const repo = githubConfig.repo.trim();
    const branch = (githubConfig.branch || "main").trim() || "main";
    const token = githubConfig.token.trim();

    isSyncing = true;
    renderSyncStatus();

    try {
      const batch = [...pendingArchive];
      const appendedBlock = batch.map(buildArchiveRecordBlock).join("\n");
      const lastItem = batch[batch.length - 1];
      const commitMsg = batch.length === 1
        ? `Add survey entry: ${lastItem.entry.name} - ${lastItem.submittedDisplay}`
        : `Add ${batch.length} survey entries (latest: ${lastItem.entry.name}) - ${lastItem.submittedDisplay}`;

      let attempts = 0;
      while (attempts < 2) {
        attempts += 1;
        const current = await fetchGitHubTextFile(owner, repo, branch, ARCHIVE_TXT_PATH, token);
        const header =
          "NEW YASHODA PUBLIC SCHOOL, HISAR — PERMANENT SURVEY ARCHIVE (APPEND-ONLY)\n\n";
        const baseText = current.exists
          ? (current.text.endsWith("\n") || current.text === "" ? current.text : `${current.text}\n`)
          : header;
        const nextText = `${baseText}${appendedBlock}`;

        try {
          await putGitHubFile({
            owner,
            repo,
            branch,
            path: ARCHIVE_TXT_PATH,
            token,
            base64Content: textToBase64(nextText),
            message: commitMsg,
            sha: current.sha
          });
          break;
        } catch (err) {
          if (err.status === 409 && attempts < 2) {
            continue;
          }
          throw err;
        }
      }

      // Remove only the synced batch from local pending list (never affects GitHub archive)
      const syncedIds = new Set(batch.map((b) => b.recordId));
      pendingArchive = pendingArchive.filter((item) => !syncedIds.has(item.recordId));
      saveStorage(STORAGE_KEYS.GITHUB_PENDING, pendingArchive);
      lastSyncResult = "ok";
      return true;
    } catch (err) {
      console.error("GitHub sync failed:", err);
      lastSyncResult = "error";
      return false;
    } finally {
      isSyncing = false;
      renderSyncStatus();
    }
  }

  // ---------- Form Submission & Local Print Queue Actions ----------
  async function handleFormSubmit(e) {
    e.preventDefault();
    if (isSubmitting) return;

    const entry = readFormValues();
    if (!validateForm(entry)) {
      showToast("Please fix the highlighted fields.", "error");
      return;
    }

    isSubmitting = true;
    renderQueueUI();

    try {
      const now = new Date();
      const submittedDisplay = formatDisplayTimestamp(now);

      if (editingIndex !== null) {
        const existing = queue[editingIndex];
        const updatedRecord = {
          ...entry,
          recordId: existing?.recordId || formatRecordId(now),
          submittedAt: now.toISOString()
        };
        queue[editingIndex] = updatedRecord;
        editingIndex = null;
        saveStorage(STORAGE_KEYS.QUEUE, queue);
        removeStorage(STORAGE_KEYS.DRAFT);

        // Append an amended entry to the permanent GitHub archive without touching prior records
        pendingArchive.push({
          recordId: updatedRecord.recordId,
          submittedAtIso: now.toISOString(),
          submittedDisplay,
          type: "AMENDED",
          entry
        });
        saveStorage(STORAGE_KEYS.GITHUB_PENDING, pendingArchive);
      } else {
        const recordId = formatRecordId(now);
        queue.push({
          ...entry,
          recordId,
          submittedAt: now.toISOString()
        });
        saveStorage(STORAGE_KEYS.QUEUE, queue);
        removeStorage(STORAGE_KEYS.DRAFT);

        pendingArchive.push({
          recordId,
          submittedAtIso: now.toISOString(),
          submittedDisplay,
          type: "NEW",
          entry
        });
        saveStorage(STORAGE_KEYS.GITHUB_PENDING, pendingArchive);
      }

      populateForm({});
      renderQueueUI();
      renderSyncStatus();

      const synced = await appendPendingRecordsToGitHub();
      if (synced) {
        showToast(`Saved ${entry.name} & backed up to GitHub.`, "success");
      } else if (hasGithubConfig()) {
        showToast(`Saved ${entry.name} locally — GitHub sync pending.`);
      } else {
        showToast(`Saved ${entry.name} to A4 Sheet queue.`, "success");
      }

      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      isSubmitting = false;
      renderQueueUI();
    }
  }

  function startEdit(idx) {
    const entry = queue[idx];
    if (!entry) return;
    editingIndex = idx;
    populateForm(entry);
    renderQueueUI();
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => nameInput.focus(), 180);
  }

  function cancelEdit() {
    editingIndex = null;
    populateForm({});
    restoreDraft();
    renderQueueUI();
  }

  function removeQueueEntry(idx) {
    const target = queue[idx];
    if (!target) return;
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

    // Only removes from local A4 Print Queue; GitHub archive and pending backup remain untouched
    saveStorage(STORAGE_KEYS.QUEUE, queue);
    renderQueueUI();
    showToast(`Removed ${target.name} from local print queue.`);
  }

  function clearLocalQueue() {
    if (queue.length === 0) return;
    if (!window.confirm(`Clear all ${queue.length} entries from the local A4 print queue? Permanent records in GitHub will NOT be deleted.`)) {
      return;
    }
    queue = [];
    if (editingIndex !== null) {
      editingIndex = null;
      populateForm({});
      restoreDraft();
    }
    saveStorage(STORAGE_KEYS.QUEUE, queue);
    renderQueueUI();
    showToast("Local A4 print queue cleared.");
  }

  // ---------- PDF Generation via pdf-lib ----------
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

    while (wrapped.length > 2 && usedFontSize > 7.5) {
      usedFontSize = Math.max(7.5, usedFontSize - 0.5);
      wrapped = wrapParagraphs(clean, font, usedFontSize, [two.maxWidth1, two.maxWidth2]);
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

  function setOutputButtonsBusy(busy) {
    const disabled = busy || queue.length === 0;
    downloadPdfBtn.disabled = disabled;
    printPdfBtn.disabled = disabled;
    archivePdfBtn.disabled = disabled;
  }

  async function handleDownloadPdf() {
    if (queue.length === 0) return;
    setOutputButtonsBusy(true);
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
      setOutputButtonsBusy(false);
    }
  }

  async function handlePrintPdf() {
    if (queue.length === 0) return;
    setOutputButtonsBusy(true);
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
      setOutputButtonsBusy(false);
    }
  }

  async function handleArchivePdfToGithub() {
    if (queue.length === 0) return;

    if (!hasGithubConfig()) {
      adminSettingsPanel.hidden = false;
      toggleAdminBtn.setAttribute("aria-expanded", "true");
      ghOwnerInput.focus();
      showToast("Configure GitHub backup settings first.", "error");
      return;
    }

    setOutputButtonsBusy(true);
    pdfArchiveStatus.hidden = false;
    pdfArchiveStatus.className = "archive-status-line";
    pdfArchiveStatus.textContent = "Uploading PDF copy to GitHub...";

    try {
      const pdfBytes = await buildFilledPdfBytes();
      const now = new Date();
      const pad = (n) => String(n).padStart(2, "0");
      const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const pdfPath = `records/pdf/NYPS_Survey_${stamp}.pdf`;

      const owner = githubConfig.owner.trim();
      const repo = githubConfig.repo.trim();
      const branch = (githubConfig.branch || "main").trim() || "main";
      const token = githubConfig.token.trim();

      await putGitHubFile({
        owner,
        repo,
        branch,
        path: pdfPath,
        token,
        base64Content: uint8ToBase64(new Uint8Array(pdfBytes)),
        message: `Archive filled PDF (${queue.length} entries) - ${formatDisplayTimestamp(now)}`
      });

      pdfArchiveStatus.textContent = `PDF archived to GitHub ✓ (${pdfPath})`;
      showToast("PDF copy archived to GitHub.", "success");
    } catch (err) {
      console.error(err);
      pdfArchiveStatus.className = "archive-status-line err";
      pdfArchiveStatus.textContent = `PDF upload failed: ${err.message}`;
      showToast("Failed to upload PDF copy to GitHub.", "error");
    } finally {
      setOutputButtonsBusy(false);
    }
  }

  // ---------- Admin Backup Settings Handlers ----------
  function setAdminMsg(msg, status) {
    adminConfigMsg.textContent = msg;
    adminConfigMsg.className = `admin-msg ${status === "ok" ? "ok" : status === "err" ? "err" : ""}`.trim();
  }

  function readAdminInputs() {
    return {
      owner: ghOwnerInput.value.trim(),
      repo: ghRepoInput.value.trim(),
      branch: ghBranchInput.value.trim() || "main",
      token: ghTokenInput.value.trim()
    };
  }

  async function handleSaveGithubSettings() {
    const next = readAdminInputs();
    githubConfig = next;
    saveStorage(STORAGE_KEYS.GITHUB_CONFIG, githubConfig);

    if (!hasGithubConfig()) {
      setAdminMsg("Settings cleared / incomplete.", "err");
      renderSyncStatus();
      return;
    }

    setAdminMsg("Settings saved locally.", "ok");
    renderSyncStatus();

    if (pendingArchive.length > 0) {
      const ok = await appendPendingRecordsToGitHub();
      if (ok) {
        setAdminMsg("Settings saved & pending records synced ✓", "ok");
      } else {
        setAdminMsg("Settings saved, but sync failed — click Test Connection.", "err");
      }
    }
  }

  async function handleTestGithubConnection() {
    const cfg = readAdminInputs();
    if (!cfg.owner || !cfg.repo || !cfg.token) {
      setAdminMsg("Enter Username, Repository, and Token first.", "err");
      return;
    }

    setAdminMsg("Testing GitHub connection...", "");
    testGithubBtn.disabled = true;

    try {
      const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`;
      const res = await fetch(url, {
        method: "GET",
        headers: githubHeaders(cfg.token),
        cache: "no-store"
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.message || `HTTP ${res.status}`);
      }

      const repoData = await res.json();
      const canPush = repoData.permissions ? repoData.permissions.push : true;
      if (canPush === false) {
        throw new Error("Token lacks write access (Contents: Read & Write required).");
      }

      setAdminMsg(`Connected to ${repoData.full_name} ✓`, "ok");
    } catch (err) {
      setAdminMsg(`Connection failed: ${err.message}`, "err");
    } finally {
      testGithubBtn.disabled = false;
    }
  }

  // ---------- Toast ----------
  function showToast(message, type = "info") {
    toastEl.textContent = message;
    toastEl.className = `toast ${type === "error" ? "error" : type === "success" ? "success" : ""}`.trim();
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 3400);
  }

  // ---------- Event Bindings ----------
  bindStrictPhoneInput(fatherPhoneInput, errorFatherPhone);
  bindStrictPhoneInput(motherPhoneInput, errorMotherPhone);

  nameInput.addEventListener("input", () => {
    if (nameInput.value.trim()) setFieldError(nameInput, errorName, "");
  });
  classInput.addEventListener("input", () => {
    if (classInput.value.trim()) setFieldError(classInput, errorClassName, "");
  });
  fatherNameInput.addEventListener("input", () => {
    if (fatherNameInput.value.trim()) setFieldError(fatherNameInput, errorFatherName, "");
  });
  form.querySelectorAll('input[name="gender"]').forEach((radio) => {
    radio.addEventListener("change", () => setFieldError(genderGroup, errorGender, ""));
  });

  expectationsInput.addEventListener("input", updateMultilineCounters);
  remarksInput.addEventListener("input", updateMultilineCounters);

  form.addEventListener("input", saveDraft);
  form.addEventListener("change", saveDraft);
  form.addEventListener("submit", handleFormSubmit);

  cancelEditBtn.addEventListener("click", cancelEdit);
  clearQueueBtn.addEventListener("click", clearLocalQueue);
  downloadPdfBtn.addEventListener("click", handleDownloadPdf);
  printPdfBtn.addEventListener("click", handlePrintPdf);
  archivePdfBtn.addEventListener("click", handleArchivePdfToGithub);

  toggleAdminBtn.addEventListener("click", () => {
    const open = adminSettingsPanel.hidden;
    adminSettingsPanel.hidden = !open;
    toggleAdminBtn.setAttribute("aria-expanded", String(open));
  });

  toggleTokenVisBtn.addEventListener("click", () => {
    const isHidden = ghTokenInput.type === "password";
    ghTokenInput.type = isHidden ? "text" : "password";
    toggleTokenVisBtn.textContent = isHidden ? "Hide" : "Show";
  });

  saveGithubBtn.addEventListener("click", handleSaveGithubSettings);
  testGithubBtn.addEventListener("click", handleTestGithubConnection);
  retrySyncBtn.addEventListener("click", async () => {
    const ok = await appendPendingRecordsToGitHub();
    if (ok) {
      showToast("Pending records synced to GitHub ✓", "success");
    } else {
      showToast("GitHub sync failed — verify settings or network.", "error");
    }
  });

  // ---------- Initialize ----------
  renderGithubConfigInputs();
  restoreDraft();
  renderQueueUI();
  renderSyncStatus();
})();
