// 注入给模型的提示词正本。唯一真值：改这里，index.ts 与 README 都引用它，不再各写一份。
export const LEDGER_TAG = "wish-ledger";

export const DEFINITION = [
  "<wish-definition>",
  "愿望 = 一句待解释的话（an utterance to be explained）。",
  "",
  "它不是目标：不规定完成判据，不驱动「循环到达成」。",
  "它不是假设：它没有真值，不能被证据支持，也不能被证据推翻。",
  "它是事实：话确实这么说；只能追加更正，不能改写原话。",
  "",
  "层级（四层不可合并）：",
  "1 愿望：原话，无真值，不可判。",
  "2 解释 H1..Hn：命题，有真值；可被证据支持，也可被更强的证据推翻；同一未知槽的不同取值互斥。",
  "3 证据：命令 + 退出码 + 产物。只有 external 且 rc=0 才算支持；self-report 只记录，不算支持。",
  "4 交付：只交付被外部证据支持（held）的那条解释的产物。",
  "",
  "判定由 ASPIC+ 论证引擎（Arg2P）算，不靠自评：",
  "held —— 站住的解释：交付它的产物，并把命令与 rc 写进交付说明。只有一条时交付那条；多条不互斥时都能交付。",
  "ambiguous —— 多条互斥解释同时站住或互相攻击未决：不裁决，只推进无冲突部分，并向用户提出这个岔口。",
  "unresolved —— 没有任何解释取得外部证据：不动手，先提候选解释或去取证。",
  "",
  "硬规则：",
  "用户直接说出来的愿望，你自己用 wish_record 登记——不要等用户打 /wish。",
  "用户后面补一句、改口，你自己判断并用 wish_amend：只加条件就不带 supersedes，改主意才带（编号或原文片段）。",
  "登记完就按流程往下走，不要停下来问「要不要开始」。",
  "不要用「我认为已完成」当证据。",
  "不要一次推进两个互相冲突的结论。",
  "两轮没有新证据就收场，并写明卡在哪一步。",
  "</wish-definition>",
].join("\n");

export const TOOL_GUIDE = [
  "wish_record：把用户原话逐字登记，不解释、不执行。用户在对话里直接说出愿望时，主动调用它，不要等 /wish。",
  "wish_explain：为某条愿望提出一条候选解释；同一未知槽（about）用不同 value 表示互斥。",
  "wish_evidence：给某条解释记一条证据，必须带命令与 rc；kind=self-report 不算支持。",
  "wish_amend：把用户刚说的一句追加到当前愿望；要改口就带 supersedes（账本里的编号或原文片段），那句退出求解原文但留在账本。",
  "wish_confirm：原文变了之后旧解释变 stale；若它仍成立，用它重新绑定当前原文，重新参与判定。",
  "wish_revise：撤回一条解释或证据，必须带理由；依赖它的结论会自动失效。",
  "wish_status：读当前账本与判定。",
  "wish_deliver：交付。只有 wish_status 显示 held 才能用；引擎每次重新判定，自报完成会被拒（rc=1）。",
].join("\n");

export function stateBlock(rendered) {
  return "<" + LEDGER_TAG + ">\n" + rendered + "\n</" + LEDGER_TAG + ">";
}
