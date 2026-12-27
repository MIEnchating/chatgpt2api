import { spawnSync } from 'node:child_process'

const scenarios = {
  海报: ['TestCanvasAgentPromptSelectsSkillsFromIntent'],
  改稿: ['TestCanvasAgentDraftsAndAppliesTextEdits', 'TestCanvasAgentTextEditBatchRejectsConcurrentChange'],
  同一问题: ['TestCanvasAgentAvoidsRepeatingAnsweredClarification'],
  多镜头: ['TestCanvasAgentDelegatedShotDescriptionsPreserveScriptAndMedia'],
  并行审阅: ['TestCanvasAgentParallelReviewsUseCurrentNodeRevisions'],
  失败恢复: ['TestCanvasAgentResumeReusesSavedMediaNodeAndTask', 'TestCanvasAgentSDKResumeDoesNotResubmitFailedPaidMedia'],
  提炼经验: ['TestCanvasAgentLearningAfterDelivery', 'TestCanvasAgentLearningBoundaries'],
  跨项目: ['TestCanvasAgentLearningAfterDelivery', 'TestAgentSkillOwnerIsolationAndRevision'],
  反馈和回滚: ['TestCanvasAgentFeedbackRevisesSelectedSkillWithoutOverwriting', 'TestAgentSkillSuggestionDoesNotReplaceLiveRules'],
}

const tests = new Set(Object.values(scenarios).flat())
const run = spawnSync('go', ['test', '-json', '-count=1', '-run', '^(' + [...tests].join('|') + ')$', './internal/service'], {
  cwd: new URL('../', import.meta.url),
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'inherit'],
})
if (run.error) throw run.error
const passed = new Set()
for (const line of run.stdout.trim().split('\n')) {
  if (!line) continue
  const event = JSON.parse(line)
  if (event.Action === 'pass') passed.add(event.Test)
  if (run.status !== 0 && event.Output) process.stderr.write(event.Output)
}
if (run.status !== 0) process.exitCode = 1
for (const [name, cases] of Object.entries(scenarios)) {
  const missing = cases.filter(test => !passed.has(test))
  console.log(name, missing.length ? '未通过 ' + missing.join(', ') : '通过')
  if (missing.length) process.exitCode = 1
}
