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
  "held —— 恰有一条解释站住：交付它的产物，并把命令与 rc 写进交付说明。",
  "ambiguous —— 多条互斥解释同时站住或互相攻击未决：不裁决，只推进无冲突部分，并向用户提出这个岔口。",
  "unresolved —— 没有任何解释取得外部证据：不动手，先提候选解释或去取证。",
  "",
  "硬规则：",
  "不要用「我认为已完成」当证据。",
  "不要一次推进两个互相冲突的结论。",
  "两轮没有新证据就收场，并写明卡在哪一步。",
  "</wish-definition>",
].join("\n");

export const TOOL_GUIDE = [
  "wish_record：把用户原话逐字登记，不解释、不执行。",
  "wish_explain：为某条愿望提出一条候选解释；同一未知槽（about）用不同 value 表示互斥。",
  "wish_evidence：给某条解释记一条证据，必须带命令与 rc；kind=self-report 不算支持。",
  "wish_revise：撤回一条解释或证据，必须带理由；依赖它的结论会自动失效。",
  "wish_status：读当前账本与判定。",
].join("\n");

export function stateBlock(rendered) {
  return "<" + LEDGER_TAG + ">\n" + rendered + "\n</" + LEDGER_TAG + ">";
}
