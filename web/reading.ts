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

export function documentBody(text:string,heading:string,options:{
  link?:(href:string,label:string)=>string|undefined,terms?:Record<string,string>,gaps?:boolean
}={}){
  // Process links only in escaped text nodes, never as HTML or external navigation.
  const linked=(html:string)=>html.replace(/<pre>[\s\S]*?<\/pre>|<code>[\s\S]*?<\/code>|(?<!!)\[([^\]<>\n]+)\]\(([^)<>\n]+)\)/g,(full,label,href)=>{
    if(!href)return full
    return options.link?.(href,label)??full
  })
  const source=text.split(/\r?\n/)
  if(source[0].trim()==='# '+heading)source.shift()
  const rows:string[]=[],plain:string[]=[]
  const flush=()=>{
    const body=plain.splice(0).join('\n')
    if(body.trim())rows.push(linked(reading(body)))
  }
  let fenced=false
  for(let i=0;i<source.length;i++){
    const line=source[i]
    if(line.startsWith('```'))fenced=!fenced
    if(fenced||!line.trim().startsWith('|')||!/^\s*\|\s*:?-+/.test(source[i+1]??'')){plain.push(line);continue}
    flush()
    const cells=(s:string,tag:string)=>s.trim().replace(/^\||\|$/g,'').split('|').map((v,n)=>{
      const term=v.trim()
      const link=options.terms&&!n&&tag==='td'&&Object.hasOwn(options.terms,term)
      const cell=link?'<button class="term-link" title="查看技术说明" data-term="'+esc(term)+'">'+esc(term)+'</button>':linked(esc(term))
      return '<'+tag+'>'+cell+'</'+tag+'>'
    }).join('')
    rows.push('<div class="table"><table><thead><tr>'+cells(line,'th')+'</tr></thead><tbody>')
    i++
    while(source[i+1]?.trim().startsWith('|')){
      rows.push('<tr>'+cells(source[++i],'td')+'</tr>')
      if(options.gaps&&source[i+1]===''&&source[i+2]?.startsWith('|')){
        rows.push('<tr aria-hidden="true" class="term-gap"><td colspan="2">&nbsp;</td></tr>')
        i++
      }
    }
    rows.push('</tbody></table></div>')
  }
  flush()
  return rows.join('')
}
