const paths={
 compass:'<circle cx="12" cy="12" r="10"/><path d="M17 5.5 14 14l-7 4.5 3-8.5Z" fill="currentColor"/>',
 download:'<path d="M5 14v5h14v-5m-7-11v12l-4-4m4 4 4-4"/>',
 layers:'<path d="m12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5"/>',
 location:'<circle cx="12" cy="12" r="7"/><circle fill="currentColor" cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3m14 0h3"/>',
 down:'<path d="m6 9 6 6 6-6"/>',
 fit:'<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/><circle cx="12" cy="12" r="3"/>',
 plus:'<path d="M4 12h16M12 4v16"/>',minus:'<path d="M4 12h16"/>',close:'<path d="M5 5l14 14M19 5 5 19"/>',
 circle:'<circle cx="12" cy="12" r="9"/><path d="M12 12h8"/><circle cx="12" cy="12" r="1.3"/>',
 polygon:'<path d="m4 8 11-4 5 14-15 2Z"/>'+[[4,8],[15,4],[20,18],[5,20]].map(([x,y])=>`<circle cx="${x}" cy="${y}" fill="white" r="2"/>`).join(''),
 area:'<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3Zm6-3v15m6-12v15"/>',
 paw:'<g fill="currentColor" stroke="none"><ellipse cx="4" cy="10" rx="2.3" ry="3.2" transform="rotate(-22 4 10)"/><ellipse cx="20" cy="10" rx="2.3" ry="3.2" transform="rotate(22 20 10)"/><ellipse cx="9" cy="6" rx="2.3" ry="3.3"/><ellipse cx="15" cy="6" rx="2.3" ry="3.3"/><path d="M5 16q7-12 14 0c2 4-1 6-4 5q-3-1-6 0c-3 1-6-1-4-5"/></g>',
 hand:'<path d="M7 12V5a1.5 1.5 0 013 0v6-8a1.5 1.5 0 013 0v8-6a1.5 1.5 0 013 0v7-4a1.5 1.5 0 013 0v7a7 7 0 01-12 5l-5-7c-1-2 1-3 2-2l3 3Z"/>',
 play:'<path fill="currentColor" d="M6 4.5q0-2 2-.8l12 7q2 1.3 0 2.6l-12 7q-2 1.2-2-.8Z"/>',
 resize:'<path d="M3 12h18m-5-5 5 5-5 5M8 7l-5 5 5 5"/>',
 bear:`<g stroke="#4b291d" stroke-width="1.1" fill="#ae5a30"><circle cx="5" cy="6" r="3.3"/><circle cx="19" cy="6" r="3.3"/><path d="M3 15Q3 4 12 4t9 11q0 6-9 6t-9-6Z"/><path d="M7 16q0-4 5-4t5 4q0 4-5 4t-5-4Z" fill="#ffe0a5" stroke="none"/><path d="M10 14h4l-2 2Z" fill="#341e13"/><path d="M12 16v1"/><circle cx="8.3" cy="11" r=".6" fill="#271a0f"/><circle cx="15.7" cy="11" r=".6" fill="#271a0f"/></g>`
};
export const icon=k=>`<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${paths[k]}</svg>`;
for(const el of document.querySelectorAll('[data-icon]'))el.innerHTML=icon(el.dataset.icon);
