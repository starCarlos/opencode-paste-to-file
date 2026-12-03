import { Plugin } from "@opencode/plugin"
import { createSetup } from "./server.js"

export default Plugin.define({
  id: "opencode-paste-to-file",
  setup: createSetup(),
})
