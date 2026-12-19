import {esc} from './ui'

// The source remains available verbatim. No active HTML, remote images or external links.
function inline(text:string){
  return esc(text).replace(/\x60([^\x60\n]+)\x60|\*\*([^*\n]+)\*\*|==([^=\n]+)==|\[\[([^\]\n]+)\]\]/g,
    (_,code,bold,mark,ref)=>code?'<code>'+code+'</code>':bold?'<strong>'+bold+'</strong>':mark?'<mark>'+mark+'</mark>':'<span class="ref">'+ref+'</span>')
}
export function reading(text:string){
  const lines=text.split(/\r?\n/)
  const blocks:string[]=[]
  for(let i=0;i<lines.length;i++){
    const line=lines[i]
    if(!line.trim())continue
    if(line.startsWith('```')){
      const start=++i
      while(i<lines.length&&!lines[i].startsWith('```'))i++
      blocks.push('<pre>'+esc(lines.slice(start,i).join('\n'))+'</pre>')
    }else if(/^#{1,6} +/.test(line)){
      blocks.push('<h4>'+inline(line.replace(/^#+ +/,''))+'</h4>')
    }else if(/^[-*] +/.test(line)){
      const items:string[]=[]
      while(/^[-*] +/.test(lines[i]??''))items.push('<li>'+inline(lines[i++].slice(2))+'</li>')
      i--
      blocks.push('<ul>'+items.join('')+'</ul>')
    }else{
      const start=i
      while(lines[i+1]?.trim()&&!/^(?:#{1,6} |[-*] |\x60{3})/.test(lines[i+1]))i++
      blocks.push('<p>'+inline(lines.slice(start,i+1).join('\n'))+'</p>')
    }
  }
  return '<div class="reading">'+blocks.join('')+'</div>'
}
