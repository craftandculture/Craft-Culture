import jsStringLiteral from '../utils/jsStringLiteral';

/**
 * The "Accept quotation" step added to the client page's order review
 *
 * A button beside WhatsApp and Email opens a short form (name, company, an
 * optional email and note) and posts the chosen quantities, by line position,
 * to /q/<slug>/accept. Prices are not sent: the server takes them from the
 * quote. Kept out of the standard template so a quote that cannot be accepted
 * (a draft being proofed, an expired or closed offer) renders exactly as
 * before.
 *
 * Reads the template's own globals: `selected()`, `cur`, `f()`, `uw()`.
 *
 * @param acceptUrl - Where the form posts
 * @returns Markup, styles and script to insert before </body>
 */
const acceptBlock = (acceptUrl: string) => `
<style>
.acc{flex:1 1 100%;display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:12px;border-radius:10px;font-size:13.5px;font-weight:700;border:1px solid var(--teal);background:var(--teal-dim);color:var(--teal2);font-family:inherit;cursor:pointer;margin-top:10px}
.accf{display:flex;flex-direction:column;gap:10px;padding:14px 20px}
.accf label{display:flex;flex-direction:column;gap:5px;font-size:12px;font-weight:600;color:var(--t2)}
.accf input,.accf textarea{font-family:inherit;font-size:14px;padding:10px 12px;border-radius:9px;border:1px solid var(--border);background:var(--surface);color:var(--text)}
.accf .hp{position:absolute;left:-9999px;width:1px;height:1px;opacity:0}
.accmsg{font-size:13px;color:var(--t2);line-height:1.5}.accmsg.err{color:var(--red)}
.accsend{padding:12px;border-radius:10px;border:none;background:var(--teal);color:#fff;font-family:inherit;font-size:14px;font-weight:700;cursor:pointer}.accsend:disabled{opacity:.5}
</style>
<div class="omodal" id="accmodal" onclick="if(event.target===this)closeAcc()"><div class="omodal-panel">
<div class="omh"><h3>Accept quotation</h3><button class="omclose" onclick="closeAcc()" aria-label="Close">&times;</button></div>
<form class="accf" id="accform" onsubmit="sendAcc(event)">
<p class="accmsg" id="accsum"></p>
<label>Your name<input name="name" required minlength="2" maxlength="120" autocomplete="name"></label>
<label>Company<input name="company" required minlength="2" maxlength="160" autocomplete="organization"></label>
<label>Email (optional)<input name="email" type="email" maxlength="200" autocomplete="email"></label>
<label>Note (optional)<textarea name="note" rows="2" maxlength="1000"></textarea></label>
<input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
<p class="accmsg" id="accout" role="status"></p>
<button class="accsend" id="accbtn" type="submit">Accept and send</button>
</form></div></div>
<script>
var ACCEPT_URL=${jsStringLiteral(acceptUrl)};
(function(){var a=document.querySelector('#ordermodal .omacts');if(!a)return;var b=document.createElement('button');b.className='acc';b.type='button';b.textContent='Accept quotation';b.onclick=openAcc;a.appendChild(b);a.style.flexWrap='wrap';})();
function openAcc(){var sel=selected();if(!sel.length)return;closeOrder();var sym=cur==='aed'?'AED ':'$';var tot=0;sel.forEach(function(x){tot+=x.q*(Number(x.tr.dataset['c'+cur])||0);});
document.getElementById('accsum').textContent=sel.length+(sel.length===1?' wine':' wines')+', indicative total '+sym+f(tot)+'. We confirm availability and send the sales order.';
document.getElementById('accout').textContent='';document.getElementById('accout').className='accmsg';document.getElementById('accbtn').disabled=false;document.getElementById('accmodal').classList.add('show');}
function closeAcc(){document.getElementById('accmodal').classList.remove('show');}
function sendAcc(e){e.preventDefault();var fm=e.target,out=document.getElementById('accout'),btn=document.getElementById('accbtn');
function v(n){var el=fm.querySelector('[name="'+n+'"]');return el?el.value.trim():'';}
var lines=selected().map(function(x){return {idx:parseInt(x.tr.getAttribute('data-idx')),units:x.q};}).filter(function(l){return l.idx>=0;});
if(!lines.length){out.textContent='Choose at least one wine.';out.className='accmsg err';return;}
btn.disabled=true;out.className='accmsg';out.textContent='Sending\\u2026';
fetch(ACCEPT_URL,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:v('name'),company:v('company'),email:v('email'),note:v('note'),website:v('website'),lines:lines})})
.then(function(r){return r.json().then(function(j){return {ok:r.ok,j:j};});})
.then(function(res){if(res.ok){out.textContent=res.j.message||'Thank you.';btn.textContent='Sent';}else{out.textContent=res.j.error||'Something went wrong.';out.className='accmsg err';btn.disabled=false;}})
.catch(function(){out.textContent='Could not send. Please check your connection and try again.';out.className='accmsg err';btn.disabled=false;});}
</script>`;

export default acceptBlock;
