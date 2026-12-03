/**
 * A small survey widget for customer sites, rendering our simple question format directly.
 *
 * Why not SurveyJS here: its runtime is about 590 KB gzipped, which is too heavy to load on
 * customers' pages. SurveyJS still renders the dashboard preview and the task runner, where size matters less.
 * Rendered inside a shadow root so site styles and widget styles don't mix.
 */
import type { Question } from "@usertest/core";

const STYLE = `
:host { all: initial; }
.w { font: 14px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #1d1d1b; background: #fff; border-radius: 12px; padding: 16px 16px 12px; position: relative; }
.x { position: absolute; top: 6px; right: 8px; border: 0; background: none; font-size: 20px; cursor: pointer; color: #6b6b66; }
.q { margin: 0 0 14px; }
.t { font-weight: 600; margin: 0 24px 8px 0; display: block; }
.scale { display: flex; flex-wrap: wrap; gap: 4px; }
.scale button { min-width: 30px; padding: 6px 0; border: 1px solid #d8d8d2; background: #fff; border-radius: 6px; cursor: pointer; font: inherit; color: inherit; }
.scale button[aria-pressed="true"] { background: #2f5bea; border-color: #2f5bea; color: #fff; }
.ends { display: flex; justify-content: space-between; font-size: 12px; color: #6b6b66; margin-top: 4px; }
label.c { display: flex; gap: 8px; align-items: center; margin: 4px 0; cursor: pointer; }
textarea { width: 100%; box-sizing: border-box; min-height: 64px; border: 1px solid #d8d8d2; border-radius: 6px; padding: 6px; font: inherit; }
.send { background: #2f5bea; color: #fff; border: 0; border-radius: 6px; padding: 8px 16px; font: inherit; cursor: pointer; }
.err { color: #c0392b; font-size: 13px; margin: 6px 0; }
.req { color: #c0392b; }
`;

export function renderWidget(host: HTMLElement, questions: Question[], onSubmit: (answers: Record<string, unknown>) => void) {
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = STYLE;
  const form = document.createElement("form");
  form.className = "w";
  form.noValidate = true;
  root.append(style, form);

  const answers: Record<string, unknown> = {};
  function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    Object.assign(node, props);
    node.append(...kids);
    return node;
  }

  const close = el("button", { type: "button", className: "x", textContent: "×", onclick: () => host.remove() });
  close.setAttribute("aria-label", "Close survey");
  form.append(close);

  questions.forEach((q, qi) => {
    const id = `utq${qi}`;
    const block = el("div", { className: "q" });
    const title = el("span", { className: "t", id: `${id}t` }, q.title);
    if (q.required) title.append(" ", el("span", { className: "req", textContent: "*" }));
    block.append(title);

    if (q.type === "nps" || q.type === "rating") {
      const [min, max] = q.type === "nps" ? [0, 10] : [1, 5];
      const scale = el("div", { className: "scale" });
      scale.setAttribute("role", "group");
      scale.setAttribute("aria-labelledby", `${id}t`);
      for (let n = min; n <= max; n++) {
        const b = el("button", { type: "button", textContent: String(n) });
        b.setAttribute("aria-pressed", "false");
        b.onclick = () => {
          answers[q.id] = n;
          scale.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        };
        scale.append(b);
      }
      block.append(scale);
      if (q.type === "nps") block.append(el("div", { className: "ends" }, el("span", {}, "Not likely"), el("span", {}, "Very likely")));
    } else if (q.type === "single" || q.type === "multi" || q.type === "yesno") {
      const choices = q.type === "yesno" ? ["Yes", "No"] : q.choices ?? [];
      choices.forEach((choice) => {
        const input = el("input", { type: q.type === "multi" ? "checkbox" : "radio", name: id, value: choice });
        input.onchange = () => {
          if (q.type === "multi") {
            const picked = Array.from(form.querySelectorAll<HTMLInputElement>(`input[name="${id}"]:checked`)).map((i) => i.value);
            answers[q.id] = picked;
          } else {
            answers[q.id] = q.type === "yesno" ? choice === "Yes" : choice;
          }
        };
        block.append(el("label", { className: "c" }, input, choice));
      });
    } else if (q.type === "text") {
      const ta = el("textarea", { maxLength: 5000 });
      ta.setAttribute("aria-labelledby", `${id}t`);
      ta.oninput = () => (answers[q.id] = ta.value);
      block.append(ta);
    }
    form.append(block);
  });

  const error = el("div", { className: "err" });
  error.setAttribute("role", "alert");
  form.append(error, el("button", { type: "submit", className: "send", textContent: "Send" }));

  form.onsubmit = (e) => {
    e.preventDefault();
    const missing = questions.find((q) => {
      const v = answers[q.id];
      return q.required && (v === undefined || v === "" || (Array.isArray(v) && v.length === 0));
    });
    if (missing) {
      error.textContent = `Please answer: ${missing.title}`;
      return;
    }
    onSubmit(answers);
    form.replaceChildren(el("p", { textContent: "Thanks for your feedback!" }));
    setTimeout(() => host.remove(), 2500);
  };
}
