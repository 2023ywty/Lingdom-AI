import {fileURLToPath} from 'node:url'
import {defineConfig} from 'vite'

// Keep the original Three.js scene independent of the controls and the record reader.
export default defineConfig({
  build:{rolldownOptions:{
    input:['index.html','debug.html','structure.html','theater.html','agent.html'].map(name=>fileURLToPath(new URL(name,import.meta.url))),
    output:{codeSplitting:{groups:[
    {name:'three-core',test:/three\.core\.js$/}
  ]}}}}
})
