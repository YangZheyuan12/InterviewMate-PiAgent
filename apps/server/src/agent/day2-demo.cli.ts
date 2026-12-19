import { runDay2AbortDemo, runDay2AgentDemo } from "./day2-demo.js";

const promptResult = await runDay2AgentDemo();
const abortResult = await runDay2AbortDemo();

console.log(
  JSON.stringify(
    {
      promptDemo: promptResult,
      abortDemo: abortResult,
    },
    null,
    2,
  ),
);
