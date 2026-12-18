import {defineConfig} from 'vite'

// Keep the original Three.js scene independent of the controls and the record reader.
export default defineConfig({
  build:{rolldownOptions:{output:{codeSplitting:{groups:[
    {name:'three-core',test:/three\.core\.js$/}
  ]}}}}
})
