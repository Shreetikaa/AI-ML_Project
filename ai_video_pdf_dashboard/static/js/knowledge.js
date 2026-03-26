let currentKnowledgeEntries = [];

const knowledgeForm = document.getElementById("knowledgeForm");
const knowledgeBtn = document.getElementById("knowledgeBtn");
const knowledgeText = document.getElementById("knowledgeText");
const knowledgeStatus = document.getElementById("knowledgeStatus");
const knowledgeEmptyState = document.getElementById("knowledgeEmptyState");
const knowledgeResults = document.getElementById("knowledgeResults");
const knowledgeEntries = document.getElementById("knowledgeEntries");
const rejectedList = document.getElementById("rejectedList");
const kbOverview = document.getElementById("kbOverview");
const copyKnowledgeBtn = document.getElementById("copyKnowledgeBtn");

const acceptedCount = document.getElementById("acceptedCount");
const rejectedCount = document.getElementById("rejectedCount");
const insertedCount = document.getElementById("insertedCount");
const kbSizeCount = document.getElementById("kbSizeCount");

function esc(s) {
  return (s || "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  }[m]));
}

function status(msg, type = "info") {
  if (!msg) {
    knowledgeStatus.innerHTML = "";
    return;
  }
  knowledgeStatus.innerHTML = `<div class="alert alert-${type} mb-0">${msg}</div>`;
}

function setLoading(btn, isLoading, loadingText = "Working…") {
  if (!btn) return;
  btn.disabled = isLoading;
  if (isLoading) {
    btn.dataset.oldText = btn.innerText;
    btn.innerText = loadingText;
  } else {
    btn.innerText = btn.dataset.oldText || btn.innerText;
  }
}

function renderEntries(entries) {
  if (!entries || entries.length === 0) {
    knowledgeEntries.innerHTML = `<div class="text-muted">No knowledge entries were accepted from this run.</div>`;
    return;
  }

  knowledgeEntries.innerHTML = entries.map((entry) => `
    <div class="knowledge-item">
      <div class="knowledge-topline">
        <span class="pill pill-strong">${esc(entry.type)}</span>
        <span class="pill">${esc(entry.context)}</span>
        <span class="pill">Confidence: ${esc(String(entry.confidence))}</span>
      </div>
      <div class="knowledge-predicate">${esc(entry.predicate)}</div>
      <div class="knowledge-sentence">${esc(entry.sentence || "")}</div>
    </div>
  `).join("");
}

function renderRejected(items) {
  if (!items || items.length === 0) {
    rejectedList.innerHTML = `<div>No rejected sentences in this run.</div>`;
    return;
  }

  rejectedList.innerHTML = items.map((item) => `<div>• ${esc(item)}</div>`).join("");
}

function renderOverview(payload) {
  const typeDistribution = payload.knowledge_base.type_distribution || {};
  const domainDistribution = payload.knowledge_base.domain_distribution || {};

  kbOverview.innerHTML = `
    <div>Total entries: <strong>${esc(String(payload.kb_update.knowledge_base_size))}</strong></div>
    <div>Inserted this run: <strong>${esc(String(payload.kb_update.inserted))}</strong></div>
    <div>Updated this run: <strong>${esc(String(payload.kb_update.updated))}</strong></div>
    <div>Conflicts linked: <strong>${esc(String(payload.kb_update.conflicts))}</strong></div>
    <div>Knowledge density: <strong>${esc(String(payload.stats.knowledge_density))}</strong></div>
    <div>Type distribution: <strong>${esc(JSON.stringify(typeDistribution))}</strong></div>
    <div>Domain distribution: <strong>${esc(JSON.stringify(domainDistribution))}</strong></div>
  `;
}

async function copyEntries() {
  if (!currentKnowledgeEntries.length) {
    status("Nothing to copy yet.", "warning");
    return;
  }

  const text = currentKnowledgeEntries.map((entry, idx) =>
    `${idx + 1}. ${entry.predicate}\nType: ${entry.type}\nContext: ${entry.context}\nSentence: ${entry.sentence || ""}`
  ).join("\n\n");

  try {
    await navigator.clipboard.writeText(text);
    status("Knowledge entries copied.", "success");
  } catch (err) {
    status(`Copy failed: ${esc(String(err))}`, "danger");
  }
}

copyKnowledgeBtn.addEventListener("click", copyEntries);

knowledgeForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const formData = new FormData(knowledgeForm);
  if (!String(formData.get("text") || "").trim() && !formData.get("file")) {
    status("Paste some source text or upload a PDF first.", "warning");
    return;
  }

  setLoading(knowledgeBtn, true, "Extracting Knowledge…");
  status("Extracting structured knowledge and updating the persistent KB…", "info");

  try {
    const response = await fetch("/api/process-knowledge", {
      method: "POST",
      body: formData,
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      status(esc(data.error || `Error ${response.status}`), "danger");
      return;
    }

    currentKnowledgeEntries = Array.isArray(data.accepted_entries) ? data.accepted_entries : [];
    knowledgeEmptyState.style.display = "none";
    knowledgeResults.style.display = "block";

    acceptedCount.innerText = currentKnowledgeEntries.length;
    rejectedCount.innerText = (data.rejected_sentences || []).length;
    insertedCount.innerText = data.kb_update?.inserted ?? 0;
    kbSizeCount.innerText = data.kb_update?.knowledge_base_size ?? 0;

    renderEntries(currentKnowledgeEntries);
    renderRejected(data.rejected_sentences || []);
    renderOverview(data);

    status("Knowledge base updated successfully.", "success");
  } catch (err) {
    status(`Client error: ${esc(String(err))}`, "danger");
  } finally {
    setLoading(knowledgeBtn, false);
  }
});
