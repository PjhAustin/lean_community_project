import type { TutorialQuestion } from "../models.js";
import { element } from "./dom.js";
import { icon } from "./graphics.js";
import { markdownView } from "./markdown.js";

// Keep four choices in balanced rows, even when only three would fit.
function fitChoices(target: HTMLElement): void {
  const width = target.getBoundingClientRect().width;
  const labels = Array.from(target.querySelectorAll(".choice-content"));
  const widest = Math.max(...labels.map(label => label.getBoundingClientRect().width));
  const gap = parseFloat(getComputedStyle(target).columnGap);
  const candidates = labels.length === 3 ? [3, 2] : [4, 2];
  const columns = candidates.find(n => n <= labels.length &&
    n * widest + (n - 1) * gap <= width) ?? 1;
  if (target.style.getPropertyValue("--columns") !== String(columns)) {
    target.style.setProperty("--columns", String(columns));
  }
}

export function quizView(
  questions: TutorialQuestion[],
  onReview: (question: TutorialQuestion, trigger: HTMLButtonElement) => void,
  onComplete?: () => void,
  signal?: AbortSignal,
): HTMLElement {
  const quiz = element("section", "tutorial-quiz");
  const header = element("header", "quiz-header");
  const heading = element("h1", "tutorial-title", "随堂练习");
  heading.tabIndex = -1;
  const progress = element("span", "tutorial-status");
  header.append(heading, progress);
  quiz.append(header);
  const answered = new Set<number>();
  const footer = element("footer", "tutorial-footer");
  const next = element("button", "check-button tutorial-next", "进入下一关");
  next.append(icon("forward"));
  next.addEventListener("click", () => onComplete?.());
  footer.append(next);
  const updateProgress = () => {
    progress.textContent = `已答 ${answered.size} / ${questions.length} 题`;
    next.disabled = answered.size !== questions.length || !onComplete;
  };
  updateProgress();
  // The header tracks the available width without changing height as choices reflow.
  const observer = new ResizeObserver(() => {
    if (quiz.isConnected) quiz.querySelectorAll<HTMLElement>(".quiz-choices").forEach(fitChoices);
  });
  observer.observe(header);
  signal?.addEventListener("abort", () => observer.disconnect(), {once: true});

  questions.forEach((question, index) => {
    const card = element("section", "quiz-card");
    const title = element("div", "quiz-title");
    title.id = `quiz-prompt-${index + 1}`;
    title.append(element("span", "quiz-number", `${index + 1}.`), markdownView(question.prompt));
    const choices = element("div", "quiz-choices");
    choices.setAttribute("role", "group");
    choices.setAttribute("aria-labelledby", title.id);
    const feedback = element("div", "quiz-feedback");
    const explanation = markdownView(question.explanation);
    explanation.id = `quiz-explanation-${index + 1}`;
    explanation.hidden = true;
    const toggle = element("button", "text-button quiz-toggle");
    const label = element("span", "", "展开解析");
    toggle.append(icon("more"), label);
    toggle.setAttribute("aria-controls", explanation.id);
    toggle.setAttribute("aria-expanded", "false");
    toggle.addEventListener("click", () => {
      explanation.hidden = !explanation.hidden;
      toggle.setAttribute("aria-expanded", String(!explanation.hidden));
      label.textContent = explanation.hidden ? "展开解析" : "收起解析";
      if (!explanation.hidden) feedback.scrollIntoView({block: "nearest"});
    });
    const review = element("button", "text-button quiz-review", "回看讲解");
    review.prepend(icon("layers"));
    review.addEventListener("click", () => onReview(question, review));
    feedback.append(toggle, review, explanation);
    feedback.hidden = true;

    const options = question.choices.map((label, i) => {
      const button = element("button", "quiz-choice");
      button.setAttribute("aria-pressed", "false");
      const content = element("span", "choice-content");
      const letter = element("span", "choice-letter", String.fromCharCode(65 + i));
      letter.setAttribute("aria-hidden", "true");
      content.append(letter, element("span", "", label));
      button.append(content);
      button.addEventListener("click", () => {
        answered.add(index);
        updateProgress();
        options.forEach((option, j) => {
          option.setAttribute("aria-pressed", String(i === j));
          option.dataset.state = question.choices[j] === question.answer ? "correct" : i === j ? "wrong" : "";
        });
        feedback.hidden = false;
        feedback.scrollIntoView({block: "nearest"});
      });
      choices.append(button);
      return button;
    });
    card.append(title, choices, feedback);
    quiz.append(card);
  });
  quiz.append(footer);
  return quiz;
}
