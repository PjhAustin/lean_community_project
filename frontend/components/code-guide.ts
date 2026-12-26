import type {ProofMethod, ProofStep} from "../models.js";
import {formatStep} from "./proof-feedback.js";
import {proofGuide} from "./proof-guide.js";

/** The first instruction follows the player's validated reference proof. */
export function codeGuide(root: HTMLElement, editor: HTMLElement, steps: ProofStep[], methods: ProofMethod[], signal?: AbortSignal): void {
  const first = steps[0];
  const shell = root.closest<HTMLElement>(".atlas-shell");
  if (!first || !shell || signal?.aborted) return;
  const method = methods.find(item => item.id === first.methodId);
  const button = shell.querySelector<HTMLElement>(`.method-code-button[data-method-id="${CSS.escape(first.methodId)}"]`);
  if (!button) return;
  shell.querySelector<HTMLButtonElement>('.atlas-toggle[aria-expanded="false"]')?.click();
  shell.querySelector<HTMLButtonElement>('.book-tab:last-child[aria-pressed="false"]')?.click();
  const examples = button.nextElementSibling as HTMLElement | null;
  const firstBlock = root.querySelector<HTMLElement>(`.proof-method[data-method-for="${CSS.escape(first.targetId)}"]`);
  const label = method?.label ?? first.methodId;
  const command = formatStep(first, new Map(methods.map(item => [item.id, item])));
  const instruction = steps.length === 1
    ? `证明树中只有一步：\`${command}\`。先写方法名，空一格，再写证明名。`
    : `我们在证明树中使用的第一步是 \`${command}\`，试着把它写进代码里！`;
  const guide = proofGuide([
    {text: "接下来，我们要将我们的证明逻辑写成**代码**！", focus: "none", advance: "next"},
    {text: `点击“方法册”中的 \`${label}\`，查看它对应的证明语句！`, focus: "method", advance: "click_method"},
    {text: `${instruction}\n\n只填写 \`by\` 后的内容。写好后，点击「提交检查」。`, focus: "code", advance: "next"},
  ], focus => {
    if (focus === "method") return [button];
    if (focus === "code") return [examples, firstBlock, editor].filter((el): el is HTMLElement => Boolean(el));
    return [];
  }, signal, () => {
    shell.removeEventListener("click", onClick);
    editor.querySelector("textarea")?.focus({preventScroll: true});
  }, {
    label: "证明代码引导", kind: "code", finishLabel: "开始编写", allowTargetKeyboard: true, observeRoot: shell,
  });
  function onClick(event: MouseEvent): void {
    if (event.target instanceof Node && button!.contains(event.target) && button!.getAttribute("aria-expanded") === "true") {
      guide.completeInteraction();
    }
  }
  shell.addEventListener("click", onClick, {signal});
}
