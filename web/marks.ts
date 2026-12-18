const shapes={
 add:'M12 5v14M5 12h14',
 minus:'M5 12h14',
 close:'M6 6l12 12M6 18L18 6',
 chevron:'m9 5 7 7-7 7',down:'m5 9 7 7 7-7', back:'m11 5-7 7 7 7M4 12h16',
 stars:'M11 4c1.1 5.6 2 6.6 7 8-5 1.2-5.9 2.4-7 8-1.1-5.6-2-6.8-7-8 5-1.4 5.9-2.4 7-8zM19 2v5M16.5 4.5h5M5 17v4M3 19h4',
 mail:'M3 5h18v14H3zM3 6l9 7 9-7',
 clock:'M5 4v5H1M4 9a8.5 8.5 0 1 1 .6 7M12 7v5l3 2',
 settings:'M3 6h5m4 0h9M3 12h11m4 0h3M3 18h3m4 0h11M8 4h4v4H8zM14 10h4v4h-4zM6 16h4v4H6z',
 person:'M8 8a4 4 0 1 1 8 0 4 4 0 1 1-8 0M4.5 21a7.5 6 0 0 1 15 0',
 open:'M4 12h16m-7-7 7 7-7 7',
 aperture:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5M8.5 12a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0',
 cycle:'M4 12a8 8 0 0 1 14-5l2 2m0-5v5h-5M20 12A8 8 0 0 1 6 17l-2-2m0 5v-5h5',
 box:'M3 7 12 2 21 7v10l-9 5-9-5V7Zm0 0 9 5 9-5M12 22V12M7.5 4.5l9 5',
 stop:'M6 6h12v12H6z',
 play:'M6 4v16l14-8z',
 eye:'M2 12q10-15 20 0-10 15-20 0zM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
 lotus:'M12 20C6 15 8 8 12 3c4 5 6 12 0 17Zm0 0C5 20 3 15 2 9q4 .4 6 3m4 8c7 0 9-5 10-11q-4 .4-6 3',
 pulse:'M2 12h5l3-7 4 14 3-7h5',
 link:'M13 6l1.5-1.5a4 4 0 1 1 5 6L17 13m-6 5-1.5 1.5a4 4 0 0 1-5-6L7 11m1 5 8-8',
 tick:'m4 12 5 5L20 6',
}
export type Icon=keyof typeof shapes
export const icon=(name:Icon,size=18)=>'<svg aria-hidden="true" viewBox="0 0 24 24" width="'+size+'" height="'+size+'" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round"><path d="'+shapes[name]+'"/></svg>'
