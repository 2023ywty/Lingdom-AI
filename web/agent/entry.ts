const mode=new URLSearchParams(location.search).get('mode')
if(mode==='flow')void import('./flow/index')
else if(mode==='design')void import('./design')
else void import('./index')
