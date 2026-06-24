(() => {
  const bank = window.QUESTION_BANK;
  const questions = bank.questions;
  const STORAGE_KEY = "xigai-review-v1";
  const CLOUD_CONFIG = window.SUPABASE_CONFIG || {};
  const typeLabels = { single: "单选题", multiple: "多选题", judge: "判断题", short: "简答题", essay: "论述题" };
  const state = loadState();
  const cloud = { client: null, user: null, enabled: false, busy: false, lastSync: null };
  let session = null;
  let selectedChapters = new Set(bank.chapters.map(item => item.number));
  let selectedTypes = new Set(Object.keys(typeLabels));
  let cloudSaveTimer = null;

  function loadState() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || { records: {}, studyDates: [] };
    } catch {
      return { records: {}, studyDates: [] };
    }
  }

  function saveState() {
    state.updatedAt = new Date().toISOString();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    scheduleCloudSave();
  }

  function recordFor(id) {
    if (!state.records[id]) state.records[id] = { attempts: 0, correct: 0, wrong: 0, activeMistake: false, recoveryStreak: 0 };
    return state.records[id];
  }

  function showView(name) {
    document.querySelectorAll(".view").forEach(el => el.classList.remove("active"));
    document.getElementById(`${name}-view`).classList.add("active");
    document.querySelectorAll(".nav-btn").forEach(el => el.classList.toggle("active", el.dataset.view === name));
    if (name === "home") renderDashboard();
    if (name === "mistakes") renderMistakes();
    if (name === "cloud") renderCloud();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  document.querySelectorAll("[data-view]").forEach(button => button.addEventListener("click", () => showView(button.dataset.view)));

  function renderDashboard() {
    const records = Object.values(state.records);
    const attempts = records.reduce((sum, r) => sum + r.attempts, 0);
    const correct = records.reduce((sum, r) => sum + r.correct, 0);
    const practiced = records.filter(r => r.attempts > 0).length;
    const mistakes = records.filter(r => r.activeMistake).length;
    document.getElementById("total-attempts").textContent = attempts;
    document.getElementById("practiced-count").textContent = practiced;
    document.getElementById("question-total").textContent = `共 ${questions.length} 题`;
    document.getElementById("active-mistakes").textContent = mistakes;
    document.getElementById("mastery-rate").textContent = attempts ? `${Math.round(correct / attempts * 100)}%` : "0%";
    document.getElementById("study-days").textContent = `${state.studyDates.length} 天`;

    const container = document.getElementById("chapter-progress");
    container.innerHTML = bank.chapters.map(chapter => {
      const ids = questions.filter(q => q.chapter === chapter.number).map(q => q.id);
      const chapterRecords = ids.map(id => state.records[id]).filter(Boolean);
      const a = chapterRecords.reduce((sum, r) => sum + r.attempts, 0);
      const c = chapterRecords.reduce((sum, r) => sum + r.correct, 0);
      const rate = a ? Math.round(c / a * 100) : 0;
      return `<div class="chapter-row"><span>${escapeHtml(chapter.title)}</span><small>${a ? rate + "%" : "未练习"}</small><div class="meter"><i style="width:${rate}%"></i></div></div>`;
    }).join("");
  }

  function renderSetup() {
    const chapterEl = document.getElementById("chapter-selector");
    chapterEl.innerHTML = bank.chapters.map(chapter =>
      `<button class="chip selected" data-chapter="${chapter.number}">${chapter.number === 0 ? "导论" : "第" + chapter.number + "章"}</button>`
    ).join("");
    chapterEl.addEventListener("click", event => {
      const button = event.target.closest("[data-chapter]");
      if (!button) return;
      const number = Number(button.dataset.chapter);
      if (selectedChapters.has(number)) selectedChapters.delete(number); else selectedChapters.add(number);
      button.classList.toggle("selected");
    });

    const availableTypes = [...new Set(questions.map(q => q.type))];
    const typeEl = document.getElementById("type-selector");
    typeEl.innerHTML = availableTypes.map(type => `<button class="chip selected" data-type="${type}">${typeLabels[type]}</button>`).join("");
    typeEl.addEventListener("click", event => {
      const button = event.target.closest("[data-type]");
      if (!button) return;
      const type = button.dataset.type;
      if (selectedTypes.has(type)) selectedTypes.delete(type); else selectedTypes.add(type);
      button.classList.toggle("selected");
    });
  }

  document.getElementById("toggle-chapters").addEventListener("click", () => {
    const allSelected = selectedChapters.size === bank.chapters.length;
    selectedChapters = new Set(allSelected ? [] : bank.chapters.map(item => item.number));
    document.querySelectorAll("[data-chapter]").forEach(button => button.classList.toggle("selected", !allSelected));
  });

  document.getElementById("quick-start").addEventListener("click", () => startSession(shuffle([...questions]).slice(0, 20), "随机练习"));
  document.getElementById("start-custom").addEventListener("click", () => {
    let pool = questions.filter(q => selectedChapters.has(q.chapter) && selectedTypes.has(q.type));
    if (!pool.length) return alert("请至少选择一个章节和一种题型。");
    if (document.getElementById("question-order").value === "random") pool = shuffle([...pool]);
    const count = document.getElementById("question-count").value;
    if (count !== "all") pool = pool.slice(0, Number(count));
    startSession(pool, "自定义练习");
  });

  function startSession(items, title) {
    if (!items.length) return alert("当前没有可练习的题目。");
    session = { items, index: 0, correct: 0, wrong: 0, wrongItems: [], history: [], selected: new Set(), answered: false, title };
    showView("quiz");
    renderQuestion();
  }

  function renderQuestion() {
    const q = session.items[session.index];
    session.selected = new Set();
    session.answered = false;
    document.getElementById("quiz-counter").textContent = `${session.index + 1} / ${session.items.length}`;
    document.getElementById("quiz-progress-bar").style.width = `${session.index / session.items.length * 100}%`;
    document.getElementById("question-chapter").textContent = q.chapterTitle;
    document.getElementById("question-type").textContent = typeLabels[q.type];
    const prior = state.records[q.id];
    document.getElementById("question-stats").textContent = prior?.attempts
      ? `历史：做过 ${prior.attempts} 次，错 ${prior.wrong || 0} 次`
      : "历史：未练过";
    document.getElementById("question-text").textContent = q.question;
    document.getElementById("question-hint").textContent = q.type === "multiple" ? "可选择多个答案" : ["short", "essay"].includes(q.type) ? "先回忆作答，再对照参考答案自评" : "请选择一个答案";
    const optionsEl = document.getElementById("options");
    optionsEl.innerHTML = q.options.map(option => `<button class="option" data-key="${option.key}"><b>${option.key}</b><span>${escapeHtml(option.text)}</span></button>`).join("");
    optionsEl.classList.toggle("hidden", !q.options.length);
    document.getElementById("written-area").classList.toggle("hidden", q.options.length > 0);
    document.getElementById("written-note").value = "";
    document.getElementById("feedback").className = "feedback hidden";
    document.getElementById("feedback").innerHTML = "";
    document.getElementById("submit-answer").classList.remove("hidden");
    document.getElementById("submit-answer").disabled = q.options.length > 0;
    document.getElementById("next-question").classList.add("hidden");
    renderSessionHistory();
  }

  document.getElementById("options").addEventListener("click", event => {
    if (session.answered) return;
    const button = event.target.closest(".option");
    if (!button) return;
    const q = session.items[session.index];
    const key = button.dataset.key;
    if (q.type === "multiple") {
      if (session.selected.has(key)) session.selected.delete(key); else session.selected.add(key);
    } else {
      session.selected.clear();
      session.selected.add(key);
    }
    document.querySelectorAll(".option").forEach(el => el.classList.toggle("selected", session.selected.has(el.dataset.key)));
    document.getElementById("submit-answer").disabled = !session.selected.size;
  });

  document.getElementById("submit-answer").addEventListener("click", () => {
    const q = session.items[session.index];
    if (["short", "essay"].includes(q.type)) return revealWrittenAnswer(q);
    gradeObjective(q);
  });

  function gradeObjective(q) {
    session.answered = true;
    const given = [...session.selected].sort().join("");
    const expected = q.answer.split("").sort().join("");
    const isCorrect = given === expected;
    applyResult(q, isCorrect);
    addSessionHistory(q, isCorrect, given || "未作答");
    document.querySelectorAll(".option").forEach(el => {
      const key = el.dataset.key;
      if (q.answer.includes(key)) el.classList.add("correct");
      if (session.selected.has(key) && !q.answer.includes(key)) el.classList.add("wrong");
      el.classList.remove("selected");
    });
    showFeedback(isCorrect, `正确答案：${q.answer}`);
    finishQuestionControls();
  }

  function revealWrittenAnswer(q) {
    session.answered = true;
    const feedback = document.getElementById("feedback");
    feedback.className = "feedback";
    feedback.innerHTML = `<strong>参考答案</strong>${escapeHtml(q.answer || "原题库未提供参考答案。")}<div class="self-grade"><button data-grade="correct">我答对了</button><button data-grade="wrong">还没掌握</button></div>`;
    document.getElementById("submit-answer").classList.add("hidden");
  }

  document.getElementById("feedback").addEventListener("click", event => {
    const button = event.target.closest("[data-grade]");
    if (!button) return;
    const q = session.items[session.index];
    const isCorrect = button.dataset.grade === "correct";
    applyResult(q, isCorrect);
    addSessionHistory(q, isCorrect, isCorrect ? "自评：答对" : "自评：还没掌握");
    document.querySelector(".self-grade").remove();
    finishQuestionControls();
  });

  function applyResult(q, isCorrect) {
    const record = recordFor(q.id);
    record.attempts++;
    if (isCorrect) {
      record.correct++;
      session.correct++;
      if (record.activeMistake) {
        record.recoveryStreak++;
        if (record.recoveryStreak >= 2) record.activeMistake = false;
      }
    } else {
      record.wrong++;
      record.activeMistake = true;
      record.recoveryStreak = 0;
      session.wrong++;
      session.wrongItems.push(q);
    }
    const today = new Date().toISOString().slice(0, 10);
    if (!state.studyDates.includes(today)) state.studyDates.push(today);
    saveState();
  }

  function addSessionHistory(q, isCorrect, given) {
    const existingIndex = session.history.findIndex(item => item.index === session.index);
    const item = {
      index: session.index,
      number: session.index + 1,
      id: q.id,
      type: q.type,
      typeLabel: typeLabels[q.type],
      chapterTitle: q.chapterTitle,
      question: q.question,
      given,
      answer: q.answer || "原题库未提供参考答案",
      isCorrect
    };
    if (existingIndex >= 0) session.history[existingIndex] = item;
    else session.history.push(item);
    renderSessionHistory(item);
  }

  function renderSessionHistory(activeItem = null) {
    const title = document.getElementById("session-history-title");
    const list = document.getElementById("session-history");
    const detail = document.getElementById("session-history-detail");
    if (!title || !list || !session) return;
    title.textContent = `${session.history.length} 题已完成`;
    if (!session.history.length) {
      list.innerHTML = `<div class="history-empty">提交答案后，这里会显示本轮做过的题。</div>`;
      detail.classList.add("hidden");
      detail.innerHTML = "";
      return;
    }
    list.innerHTML = session.history.map(item => `
      <button class="history-item ${item.isCorrect ? "correct" : "wrong"}" data-history-index="${item.index}">
        <span class="badge">${item.isCorrect ? "✓" : "!"}</span>
        <span><p>${escapeHtml(item.question)}</p><small>${escapeHtml(item.chapterTitle)} · ${escapeHtml(item.typeLabel)}</small></span>
        <small>#${item.number}</small>
      </button>
    `).join("");
    if (activeItem) showHistoryDetail(activeItem);
  }

  function showHistoryDetail(item) {
    const detail = document.getElementById("session-history-detail");
    if (!detail) return;
    detail.className = "history-detail";
    detail.innerHTML = `
      <strong>${item.isCorrect ? "答对了" : "答错/未掌握"} · 第 ${item.number} 题</strong>
      <div>${escapeHtml(item.question)}</div>
      <div>你的答案：${escapeHtml(item.given)}</div>
      <div>正确答案：${escapeHtml(item.answer)}</div>
    `;
  }

  function showFeedback(isCorrect, text) {
    const feedback = document.getElementById("feedback");
    feedback.className = `feedback ${isCorrect ? "" : "wrong-feedback"}`;
    feedback.innerHTML = `<strong>${isCorrect ? "回答正确" : "这题需要再巩固"}</strong>${escapeHtml(text)}`;
  }

  function finishQuestionControls() {
    document.getElementById("submit-answer").classList.add("hidden");
    const next = document.getElementById("next-question");
    next.textContent = session.index === session.items.length - 1 ? "查看结果" : "下一题";
    next.classList.remove("hidden");
  }

  document.getElementById("next-question").addEventListener("click", () => {
    if (session.index < session.items.length - 1) {
      session.index++;
      renderQuestion();
    } else {
      renderResult();
    }
  });

  document.getElementById("session-history")?.addEventListener("click", event => {
    const button = event.target.closest("[data-history-index]");
    if (!button || !session) return;
    const item = session.history.find(entry => entry.index === Number(button.dataset.historyIndex));
    if (item) showHistoryDetail(item);
  });

  document.getElementById("clear-history-detail")?.addEventListener("click", () => {
    document.getElementById("session-history-detail")?.classList.add("hidden");
  });

  document.getElementById("exit-quiz").addEventListener("click", () => {
    if (confirm("确定退出本轮练习吗？已完成的答题记录会保留。")) showView("home");
  });

  function renderResult() {
    const total = session.correct + session.wrong;
    const percent = total ? Math.round(session.correct / total * 100) : 0;
    document.getElementById("result-percent").textContent = `${percent}%`;
    document.getElementById("result-title").textContent = percent >= 90 ? "状态很稳，继续保持" : percent >= 70 ? "基础不错，再补几个缺口" : "别急，错题就是复习地图";
    document.getElementById("result-copy").textContent = session.wrong ? `本轮有 ${session.wrong} 道题进入待巩固列表，建议趁热再练一次。` : "本轮没有新增错题，漂亮！";
    document.getElementById("result-correct").textContent = session.correct;
    document.getElementById("result-wrong").textContent = session.wrong;
    document.getElementById("result-total").textContent = total;
    document.getElementById("retry-wrong").disabled = !session.wrongItems.length;
    showView("result");
  }

  document.getElementById("retry-wrong").addEventListener("click", () => startSession(shuffle([...session.wrongItems]), "本轮错题"));

  function activeMistakeQuestions() {
    return questions.filter(q => state.records[q.id]?.activeMistake);
  }

  document.getElementById("start-mistakes").addEventListener("click", () => startSession(shuffle(activeMistakeQuestions()), "错题练习"));

  function renderMistakes() {
    const items = activeMistakeQuestions();
    document.getElementById("start-mistakes").disabled = !items.length;
    const byChapter = new Map();
    items.forEach(q => byChapter.set(q.chapterTitle, (byChapter.get(q.chapterTitle) || 0) + 1));
    document.getElementById("mistake-summary").innerHTML = items.length
      ? [...byChapter.entries()].map(([name, count]) => `<span class="summary-pill">${escapeHtml(name)} · ${count} 题</span>`).join("")
      : "";
    document.getElementById("mistake-list").innerHTML = items.length
      ? items.sort((a, b) => (state.records[b.id].wrong - state.records[a.id].wrong)).map(q => {
          const record = state.records[q.id];
          return `<article class="mistake-item"><div><small>${escapeHtml(q.chapterTitle)} · ${typeLabels[q.type]}</small><p>${escapeHtml(q.question)}</p></div><small>错 ${record.wrong} 次<br>巩固 ${record.recoveryStreak}/2</small></article>`;
        }).join("")
      : `<div class="empty-state"><h2>错题本还是空的</h2><p>先去刷一轮题，错题会自动收进这里。</p></div>`;
  }

  function cloudConfigured() {
    return Boolean(CLOUD_CONFIG.url && CLOUD_CONFIG.anonKey && window.supabase);
  }

  function normalizeLoginAccount(value) {
    const trimmed = String(value || "").trim();
    return trimmed.includes("@") ? trimmed : `${trimmed}@xigai.local`;
  }

  async function initCloud() {
    if (!cloudConfigured()) {
      cloud.enabled = false;
      renderCloud();
      return;
    }
    cloud.client = window.supabase.createClient(CLOUD_CONFIG.url, CLOUD_CONFIG.anonKey);
    cloud.enabled = true;
    const { data } = await cloud.client.auth.getSession();
    cloud.user = data.session?.user || null;
    cloud.client.auth.onAuthStateChange(async (_event, sessionData) => {
      cloud.user = sessionData?.user || null;
      if (cloud.user) await syncFromCloud();
      renderDashboard();
      renderMistakes();
      renderCloud();
    });
    if (cloud.user) await syncFromCloud();
    renderCloud();
  }

  function renderCloud(message = "") {
    const status = document.getElementById("cloud-status");
    if (!status) return;
    const form = document.getElementById("cloud-auth-form");
    const panel = document.getElementById("cloud-user-panel");
    if (!cloud.enabled) {
      status.className = "cloud-status";
      status.innerHTML = "云同步还没有启用：需要先在 <code>supabase-config.js</code> 中填入后端配置。当前答题记录仍会保存在本机浏览器。";
      form.classList.remove("hidden");
      panel.classList.add("hidden");
      return;
    }
    if (cloud.user) {
      status.className = "cloud-status ready";
      const name = cloud.user.email?.replace(/@xigai\.local$/, "") || "当前账号";
      status.textContent = message || `已登录：${name}${cloud.lastSync ? " · 上次同步 " + new Date(cloud.lastSync).toLocaleString() : ""}`;
      form.classList.add("hidden");
      panel.classList.remove("hidden");
    } else {
      status.className = message ? "cloud-status" : "cloud-status neutral";
      status.textContent = message || "未登录。登录后会把本机记录合并到云端，之后可在手机和电脑间同步。";
      form.classList.remove("hidden");
      panel.classList.add("hidden");
    }
  }

  function mergeProgress(local, remote) {
    const merged = {
      records: { ...(remote?.records || {}) },
      studyDates: [...new Set([...(remote?.studyDates || []), ...(local?.studyDates || [])])].sort(),
      updatedAt: new Date().toISOString()
    };
    for (const [id, localRecord] of Object.entries(local?.records || {})) {
      const remoteRecord = merged.records[id] || {};
      merged.records[id] = {
        attempts: Math.max(localRecord.attempts || 0, remoteRecord.attempts || 0),
        correct: Math.max(localRecord.correct || 0, remoteRecord.correct || 0),
        wrong: Math.max(localRecord.wrong || 0, remoteRecord.wrong || 0),
        activeMistake: Boolean(localRecord.activeMistake || remoteRecord.activeMistake),
        recoveryStreak: Math.max(localRecord.recoveryStreak || 0, remoteRecord.recoveryStreak || 0)
      };
      if (merged.records[id].recoveryStreak >= 2) merged.records[id].activeMistake = false;
    }
    return merged;
  }

  function replaceLocalState(nextState) {
    state.records = nextState.records || {};
    state.studyDates = nextState.studyDates || [];
    state.updatedAt = nextState.updatedAt || new Date().toISOString();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  async function syncFromCloud() {
    if (!cloud.enabled || !cloud.user || cloud.busy) return;
    cloud.busy = true;
    try {
      const { data, error } = await cloud.client
        .from("review_progress")
        .select("data")
        .eq("user_id", cloud.user.id)
        .maybeSingle();
      if (error) throw error;
      const merged = mergeProgress(state, data?.data || {});
      replaceLocalState(merged);
      await uploadCloudState();
      cloud.lastSync = new Date().toISOString();
    } catch (error) {
      renderCloud(`同步失败：${error.message || error}`);
    } finally {
      cloud.busy = false;
    }
  }

  async function uploadCloudState() {
    if (!cloud.enabled || !cloud.user) return;
    const payload = {
      user_id: cloud.user.id,
      data: { records: state.records || {}, studyDates: state.studyDates || [], updatedAt: new Date().toISOString() },
      updated_at: new Date().toISOString()
    };
    const { error } = await cloud.client.from("review_progress").upsert(payload);
    if (error) throw error;
    cloud.lastSync = new Date().toISOString();
  }

  function scheduleCloudSave() {
    if (!cloud.enabled || !cloud.user) return;
    clearTimeout(cloudSaveTimer);
    cloudSaveTimer = setTimeout(() => uploadCloudState().then(() => renderCloud()).catch(error => renderCloud(`自动同步失败：${error.message || error}`)), 900);
  }

  async function authWithPassword(mode) {
    if (!cloud.enabled) return renderCloud();
    const email = normalizeLoginAccount(document.getElementById("cloud-email").value);
    const password = document.getElementById("cloud-password").value;
    if (!email || !password) return renderCloud("请填写账号和密码。");
    if (password.length < 6) return renderCloud("密码至少 6 位。");
    renderCloud(mode === "signup" ? "正在注册..." : "正在登录...");
    const result = mode === "signup"
      ? await cloud.client.auth.signUp({ email, password })
      : await cloud.client.auth.signInWithPassword({ email, password });
    if (result.error) return renderCloud(result.error.message);
    cloud.user = result.data.user || result.data.session?.user || null;
    if (cloud.user) await syncFromCloud();
    renderCloud(mode === "signup" ? "注册成功，已同步本机记录。" : "登录成功，已同步记录。");
  }

  document.getElementById("cloud-login")?.addEventListener("click", () => authWithPassword("login"));
  document.getElementById("cloud-signup")?.addEventListener("click", () => authWithPassword("signup"));
  document.getElementById("cloud-sync-now")?.addEventListener("click", async () => {
    await syncFromCloud();
    renderDashboard();
    renderMistakes();
    renderCloud("同步完成。");
  });
  document.getElementById("cloud-logout")?.addEventListener("click", async () => {
    if (cloud.enabled) await cloud.client.auth.signOut();
    cloud.user = null;
    renderCloud("已退出登录。本机记录仍保留。");
  });

  function shuffle(items) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char]));
  }

  renderSetup();
  renderDashboard();
  initCloud();
})();
