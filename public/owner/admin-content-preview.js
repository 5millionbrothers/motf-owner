(() => {
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function imageUrl(value) {
    try { const url = new URL(value); return ["http:", "https:"].includes(url.protocol) ? url.href : ""; }
    catch { return ""; }
  }
  window.motfPreviewAdminContent = (kind, draft) => {
    const dialog = document.createElement("dialog");
    dialog.className = "admin-content-preview";
    dialog.setAttribute("aria-label", "이용자 화면 미리보기");
    const objectUrl = draft.imageFile?.type.startsWith("image/") ? URL.createObjectURL(draft.imageFile) : "";
    const image = objectUrl || imageUrl(draft.image);
    const title = esc(draft.title || "제목");
    const photo = image ? `<img src="${esc(image)}" alt="">` : "";
    const action = draft.button ? `<span class="admin-preview-action">${esc(draft.button)} <span aria-hidden="true">→</span></span>` : "";
    const summary = draft.summary ? `<p>${esc(draft.summary)}</p>` : "";
    const body = draft.body ? `<p>${esc(draft.body)}</p>` : "";
    const exampleObjectUrls = (draft.exampleFiles || []).filter(file => file.type.startsWith("image/")).map(file => URL.createObjectURL(file));
    const exampleImages = [...(draft.exampleImages || []).map(imageUrl).filter(Boolean), ...exampleObjectUrls];
    const examples = draft.exampleQuestions || exampleImages.length
      ? `<section class="admin-preview-examples"><h3>예시 문제</h3>${draft.exampleQuestions ? `<p>${esc(draft.exampleQuestions)}</p>` : ""}${exampleImages.length ? `<div>${exampleImages.map(url => `<img src="${esc(url)}" alt="">`).join("")}</div>` : ""}</section>` : "";
    let content;
    if (kind === "banner") {
      content = `<article class="admin-preview-hero ${draft.theme === "guide" ? "guide" : ""}">${photo}<div><small>${esc(draft.label)}</small><h2>${title}</h2>${summary}${action}</div><small class="admin-preview-counter">${esc(draft.counter || "01 / 01")}</small></article>`;
    } else if (kind === "popup") {
      const position = ["center", "top", "bottom-right"].includes(draft.position) ? draft.position : "center";
      const style = ["classic", "image", "notice"].includes(draft.style) ? draft.style : "classic";
      content = `<div class="admin-preview-stage" data-position="${position}"><article class="admin-preview-popup" data-style="${style}">${style === "notice" ? "" : photo}<div><h2>${title}</h2>${body}<div class="admin-preview-actions">${action}<span class="admin-preview-action">닫기</span></div>${draft.days ? `<small>□ ${draft.days === 1 ? "오늘 그만 보기" : `${draft.days}일간 그만 보기`}</small>` : ""}</div></article></div>`;
    } else {
      content = `<article class="admin-preview-post">${kind === "recreation" ? photo : ""}<small>${esc(draft.label)}${kind === "community" ? " · 운영팀" : ""}</small><h2>${title}</h2>${summary}${draft.meta?.length ? `<p>${esc(draft.meta.join(" · "))}</p>` : ""}${kind !== "recreation" ? photo : ""}${draft.materials ? `<p><strong>준비물</strong> ${esc(draft.materials)}</p>` : ""}${body}${examples}${draft.script ? `<p><strong>진행 대본</strong>\n${esc(draft.script)}</p>` : ""}${action}</article>`;
    }
    dialog.innerHTML = `<header><strong>이용자 화면 미리보기</strong><div><button type="button" class="secondary-btn" data-preview-size aria-pressed="false">모바일</button><button type="button" class="secondary-btn" data-preview-close>닫기</button></div></header><div class="admin-preview-viewport">${content}</div>`;
    dialog.addEventListener("click", event => {
      const button = event.target.closest("[data-preview-size]");
      if (button) button.setAttribute("aria-pressed", String(dialog.classList.toggle("preview-mobile")));
      if (event.target.closest("[data-preview-close]")) dialog.close();
    });
    dialog.addEventListener("close", () => {
      [...(objectUrl ? [objectUrl] : []), ...exampleObjectUrls].forEach(url => URL.revokeObjectURL(url));
      dialog.remove();
    }, { once:true });
    document.body.append(dialog);
    dialog.showModal();
  };
})();
