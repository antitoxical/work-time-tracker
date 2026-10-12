export function setupDialogs() {
  const modals=[...document.querySelectorAll('.modal')];
  let active=null;
  let returnFocus=null;
  function update() {
    const next=modals.find(m=>!m.classList.contains('hidden')) || null;
    if(next===active) return;
    if(!active && next) returnFocus=document.activeElement;
    active=next;
    document.querySelector('.app').inert=!!active;
    document.querySelector('footer').inert=!!active;
    document.body.style.overflow=active?'hidden':'';
    if(active) {
      const first=active.querySelector('input:not([type="hidden"]),button,select');
      (first || active).focus();
    } else if(returnFocus?.isConnected) {returnFocus.focus(); returnFocus=null;}
  }
  for(const [index,modal] of modals.entries()) {
    const heading=modal.querySelector('h2');
    heading.id ||= `dialog-title-${index}`;
    modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-labelledby',heading.id);modal.tabIndex=-1;
    new MutationObserver(update).observe(modal,{attributes:true,attributeFilter:['class']});
    modal.addEventListener('click',event=>{if(event.target===modal)modal.classList.add('hidden');});
  }
  document.addEventListener('keydown',event=>{
    if(!active) return;
    if(event.key==='Escape') {event.preventDefault();active.classList.add('hidden');return;}
    if(event.key!=='Tab') return;
    const items=[...active.querySelectorAll('button,input:not([type="hidden"]),select,a[href],[tabindex="0"]')].filter(el=>!el.disabled && el.getClientRects().length);
    const first=items[0],last=items.at(-1);
    if(!items.length){event.preventDefault();active.focus();return;}
    if(event.shiftKey && (document.activeElement===first || !active.contains(document.activeElement))) {event.preventDefault();last.focus();}
    else if(!event.shiftKey && (document.activeElement===last || !active.contains(document.activeElement))) {event.preventDefault();first.focus();}
  });
  update();
}
