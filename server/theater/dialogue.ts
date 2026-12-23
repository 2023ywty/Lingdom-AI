import type {Receipt} from '../store.ts'

// Only the terminal assistant message crosses the dialogue boundary.
export function expression(receipt?:Receipt){
  if(!receipt||receipt.end_turn===false||receipt.items.some(i=>i.type==='function_call'))return ''
  const messages=receipt.items.filter(i=>i.type==='message'&&i.role==='assistant')
  const answer=messages.findLast(i=>i.phase==='final_answer')??messages.at(-1)
  if(!answer||answer.phase!=null&&answer.phase!=='final_answer')return ''
  const text=answer.content?.filter(c=>c.type==='output_text').map(c=>c.text).join('')??''
  return text.trim()?text:''
}
