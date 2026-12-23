import type {ToolAccess} from '../server/store.ts'

// Unset means "activate on first attachment" when the action starts without a project.
export function launchAccess(input:Partial<ToolAccess>|undefined,workspace:boolean){
  const access={...input}
  delete access.apply_patch
  delete access.view_image
  if(!workspace){
    if(access.files==='initial')delete access.files
    if(access.write_file==='initial')delete access.write_file
  }
  return access
}
