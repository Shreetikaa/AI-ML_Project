// static/js/video.js
// UI/UX focused: loading states, disable/enable buttons, smooth scroll, quiz UI, and 429 cooldown handling.
// Assumes these endpoints already exist (no backend changes):
// POST /api/process-video (multipart file=mp4)
// POST /api/process-youtube (json {youtube_url})
// POST /api/generate-quiz (json {run_id, difficulty, num_questions})

let currentRunId = null;
let currentQuiz = [];

const videoForm = document.getElementById("videoForm");
const videoFile = document.getElementById("videoFile");
const videoBtn = document.getElementById("videoBtn");

const ytUrl = document.getElementById("ytUrl");
const ytBtn = document.getElementById("ytBtn");

const videoStatus = document.getElementById("videoStatus");
const videoEmptyState = document.getElementById("videoEmptyState");
const summaryBlock = document.getElementById("summaryBlock");
const summaryText = document.getElementById("summaryText");
const copySummaryBtn = document.getElementById("copySummaryBtn");
const copyQuizBtn = document.getElementById("copyQuizBtn");

const usedPill = document.getElementById("usedPill");
const sourcePill = document.getElementById("sourcePill");

const difficultyEl = document.getElementById("difficulty");
const numQuestionsEl = document.getElementById("numQuestions");
const genQuizBtn = document.getElementById("genQuizBtn");
const quizMeta = document.getElementById("quizMeta");

const quizArea = document.getElementById("quizArea");
const submitQuizBtn = document.getElementById("submitQuizBtn");
const resetQuizBtn = document.getElementById("resetQuizBtn");
const scoreArea = document.getElementById("scoreArea");

let ytCooldownTimer = null;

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
  if (!msg) { videoStatus.innerHTML = ""; return; }
  videoStatus.innerHTML = `<div class="alert alert-${type} mb-0">${msg}</div>`;
}

function setLoading(btn, isLoading, textWhenLoading = "Working…", textWhenDone = null) {
  if (!btn) return;
  btn.disabled = isLoading;
  if (isLoading) {
    btn.dataset.oldText = btn.innerText;
    btn.innerText = textWhenLoading;
  } else {
    btn.innerText = textWhenDone || btn.dataset.oldText || btn.innerText;
  }
}

function clearYtCooldown() {
  if (ytCooldownTimer) {
    clearInterval(ytCooldownTimer);
    ytCooldownTimer = null;
  }
}

function startYtCooldown(seconds = 60) {
  clearYtCooldown();
  ytBtn.disabled = true;

  let left = seconds;
  status(`Gemini is busy (rate limit). Try again in <b>${left}s</b>.`, "warning");

  ytCooldownTimer = setInterval(() => {
    left -= 1;
    if (left <= 0) {
      clearYtCooldown();
      ytBtn.disabled = false;
      status("You can try again now ✅", "info");
      return;
    }
    status(`Gemini is busy (rate limit). Try again in <b>${left}s</b>.`, "warning");
  }, 1000);
}

function resetQuizUI() {
  currentQuiz = [];
  quizMeta.style.display = "none";
  quizArea.innerHTML = "";
  scoreArea.innerHTML = "";
  submitQuizBtn.style.display = "none";
  resetQuizBtn.style.display = "none";
  if (copyQuizBtn) copyQuizBtn.disabled = true;
}

function showSummary(run) {
  currentRunId = run.id;

  if (videoEmptyState) videoEmptyState.style.display = "none";
  summaryText.innerText = run.summary || "";
  summaryBlock.style.display = "block";

  if (usedPill) {
    usedPill.style.display = "inline-flex";
    usedPill.innerText = `Used: ${run.used || "unknown"}`;
  }

  if (sourcePill) {
    sourcePill.style.display = "inline-flex";
    sourcePill.innerText = `Source: ${run.source_type || "video"}`;
  }

  genQuizBtn.disabled = false;
  resetQuizUI();

  summaryBlock.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderQuiz(quiz) {
  quizArea.innerHTML = "";
  if (copyQuizBtn) copyQuizBtn.disabled = !(quiz && quiz.length);
  if (!quiz || quiz.length === 0) {
    quizArea.innerHTML = `<div class="text-muted">No quiz generated.</div>`;
    return;
  }

  quizArea.innerHTML = quiz.map((q, idx) => {
    const opts = Array.isArray(q.options) ? q.options : [];
    return `
      <div class="mb-3 p-3 border rounded-4 bg-white">
        <div class="fw-semibold mb-2">${idx + 1}. ${esc(q.question || "")}</div>
        ${opts.map((opt, i) => `
          <div class="form-check">
            <input class="form-check-input" type="radio" name="q${idx}" id="q${idx}_o${i}" value="${i}">
            <label class="form-check-label" for="q${idx}_o${i}">${esc(opt)}</label>
          </div>
        `).join("")}
        <div id="feedback_${idx}" class="mt-2"></div>
      </div>
    `;
  }).join("");
}

async function copyText(value, successMessage) {
  if (!value) {
    status("Nothing to copy yet.", "warning");
    return;
  }

  try {
    await navigator.clipboard.writeText(value);
    status(successMessage, "success");
  } catch (err) {
    status(`Copy failed: ${esc(String(err))}`, "danger");
  }
}

function buildQuizText() {
  if (!currentQuiz || currentQuiz.length === 0) return "";

  return currentQuiz.map((q, idx) => {
    const options = (q.options || []).map((opt, optIdx) => `${String.fromCharCode(65 + optIdx)}. ${opt}`).join("\n");
    const answer = q.options && Number.isInteger(q.answer_index) ? q.options[q.answer_index] : "";
    return `${idx + 1}. ${q.question}\n${options}\nAnswer: ${answer}`;
  }).join("\n\n");
}

function gradeQuiz() {
  if (!currentQuiz || currentQuiz.length === 0) {
    status("No quiz to submit.", "warning");
    return;
  }

  let score = 0;
  let answered = 0;

  currentQuiz.forEach((q, idx) => {
    const answerIndex = q.answer_index;
    const selected = document.querySelector(`input[name="q${idx}"]:checked`);
    const feedback = document.getElementById(`feedback_${idx}`);

    if (!selected) {
      feedback.innerHTML = `<div class="text-warning fw-semibold">Not answered.</div>`;
      return;
    }

    answered += 1;
    const chosen = parseInt(selected.value, 10);

    if (chosen === answerIndex) {
      score += 1;
      feedback.innerHTML = `<div class="text-success fw-semibold">Correct ✅</div>`;
    } else {
      const correctText = (q.options && q.options[answerIndex]) ? q.options[answerIndex] : "N/A";
      const chosenText = (q.options && q.options[chosen]) ? q.options[chosen] : "N/A";
      feedback.innerHTML = `
        <div class="text-danger fw-semibold">Incorrect ❌</div>
        <div class="small text-muted">Your answer: <b>${esc(chosenText)}</b></div>
        <div class="small text-muted">Correct answer: <b>${esc(correctText)}</b></div>
      `;
    }
  });

  scoreArea.innerHTML = `
    <div class="alert alert-primary">
      <div class="fw-bold">Score: ${score} / ${currentQuiz.length}</div>
      <div class="small">Answered: ${answered} / ${currentQuiz.length}</div>
    </div>
  `;

  status("Submitted ✅ Scroll down to see the results for each question.", "success");
  scoreArea.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function generateQuiz() {
  if (!currentRunId) {
    status("Generate a summary first.", "warning");
    return;
  }

  const difficulty = difficultyEl.value;
  const num_questions = parseInt(numQuestionsEl.value, 10);

  setLoading(genQuizBtn, true, "Generating Quiz…");
  submitQuizBtn.style.display = "none";
  resetQuizBtn.style.display = "none";
  scoreArea.innerHTML = "";
  quizArea.innerHTML = "";
  quizMeta.style.display = "none";

  status("Generating quiz… please wait.", "info");

  try {
    const res = await fetch("/api/generate-quiz", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ run_id: currentRunId, difficulty, num_questions }),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      status(esc(data.error || `Error ${res.status}`), "danger");
      return;
    }

    currentQuiz = Array.isArray(data.quiz) ? data.quiz : [];

    quizMeta.style.display = "block";
    quizMeta.innerHTML =
      `Selected: <b>${esc(difficulty)}</b> • <b>${num_questions}</b> questions` +
      (data.used ? ` • Used: <b>${esc(data.used)}</b>` : "");

    renderQuiz(currentQuiz);

    submitQuizBtn.style.display = "inline-block";
    resetQuizBtn.style.display = "inline-block";

    status("Quiz ready ✅ Answer the questions and submit.", "success");
    quizArea.scrollIntoView({ behavior: "smooth", block: "start" });
  } finally {
    setLoading(genQuizBtn, false);
  }
}

function resetAll() {
  resetQuizUI();
  scoreArea.innerHTML = "";
  status("");
  if (videoEmptyState) videoEmptyState.style.display = "block";
  summaryBlock.style.display = "none";
  currentRunId = null;
}

genQuizBtn.addEventListener("click", generateQuiz);
submitQuizBtn.addEventListener("click", gradeQuiz);
resetQuizBtn.addEventListener("click", resetAll);
copySummaryBtn.addEventListener("click", () => copyText(summaryText.innerText.trim(), "Summary copied."));
copyQuizBtn.addEventListener("click", () => copyText(buildQuizText(), "Quiz copied."));

// MP4 summary
videoForm.addEventListener("submit", async (e) => {
  e.preventDefault();

  if (!videoFile.files || videoFile.files.length === 0) {
    status("Please choose an MP4 first.", "warning");
    return;
  }

  resetAll();
  genQuizBtn.disabled = true;

  setLoading(videoBtn, true, "Generating Summary…");
  setLoading(ytBtn, true, "Please wait…");

  status("Generating summary from video… this can take some time.", "info");

  const formData = new FormData();
  formData.append("file", videoFile.files[0]);

  try {
    const res = await fetch("/api/process-video", { method: "POST", body: formData });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      status(esc(data.error || `Error ${res.status}`), "danger");
      return;
    }

    showSummary(data);
    status("Summary ready ✅ Now choose quiz options below.", "success");
  } catch (err) {
    status(`Client error: ${esc(String(err))}`, "danger");
  } finally {
    setLoading(videoBtn, false, null, "Generate Summary");
    // re-enable ytBtn (unless cooldown running)
    if (!ytCooldownTimer) setLoading(ytBtn, false, null, "Generate Summary");
  }
});

// YouTube summary
ytBtn.addEventListener("click", async () => {
  const url = (ytUrl.value || "").trim();
  if (!url) {
    status("Please paste a public YouTube URL.", "warning");
    return;
  }

  resetAll();
  genQuizBtn.disabled = true;

  clearYtCooldown();
  setLoading(ytBtn, true, "Generating Summary…");
  setLoading(videoBtn, true, "Please wait…");

  status("Generating summary from YouTube… please wait.", "info");

  try {
    const res = await fetch("/api/process-youtube", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ youtube_url: url }),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      const err = (data && data.error) ? String(data.error) : `Error ${res.status}`;

      // 429 cooldown handling
      if (res.status === 429 || err.includes("rate-limited") || err.includes("429")) {
        startYtCooldown(60);
        return;
      }

      status(esc(err), "danger");
      return;
    }

    showSummary(data);
    status("Summary ready ✅ Now choose quiz options below.", "success");
  } catch (err) {
    status(`Client error: ${esc(String(err))}`, "danger");
  } finally {
    // only restore if cooldown isn't running
    if (!ytCooldownTimer) setLoading(ytBtn, false, null, "Generate Summary");
    setLoading(videoBtn, false, null, "Generate Summary");
  }
});
