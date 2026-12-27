function createIcons(){if(window.lucide&&typeof window.lucide.createIcons==='function')window.lucide.createIcons();}
function settingsError(error){alert('Не удалось сохранить настройки: '+((error&&error.message)||'проверьте права доступа и журнал приложения.'));loadData();}
function saveSetting(method,args){return Promise.resolve().then(function(){return pywebview.api[method].apply(pywebview.api,args)}).catch(settingsError);}
var TM={bond:'Облигации',share:'Акции',etf:'Фонды',metal:'Драгметаллы',currency:'Валюта',futures:'Фьючерсы',sp:'СП',option:'Опционы'};
var TL={amortization:'Амортизация',coupon:'Купон',offer:'Оферта',call:'Колл-оферта',maturity:'Погашение',dividend:'Дивиденд'};
var DEFAULT_PRIMARY='#B8F34A';
var LI={bond:'landmark',share:'trending-up',etf:'layers',metal:'layers',currency:'circle-dollar-sign',futures:'zap',sp:'box',option:'target'};
var TYPE_SHORT={bond:'Облигация',share:'Акция',etf:'Фонд',metal:'Драгметаллы',currency:'Валюта',futures:'Фьючерс',sp:'СП',option:'Опцион'};
var posQtyMin=null,posQtyMax=null; // фильтр по количеству (от/до)
var allocChart=null,couponChart=null,historyChart=null,accountChart=null,currencyChart=null;
var D=null,allocMode='types',selAcc='all',historyRange='1m';
// Карта connection_name → broker (tbank/sber/alfa/bks). Заполняется при загрузке
// через pywebview.api.get_connections(). Используется для иконок банков в dropdown.
var _connByName = {};
function loadConnectionsMap(){
  try{
    pywebview.api.get_connections().then(function(r){
      var conns = JSON.parse(r||'[]');
      _connByName = {};
      conns.forEach(function(c){ if(c && c.name) _connByName[c.connection_id||c.name] = c.broker || 'tbank'; });
      // Перерисовать dropdown с новыми иконками если данные уже есть
      if(D) try{ render(D); }catch(e){}
    }).catch(function(){});
  }catch(e){}
}
// Маппинг broker → файл SVG (имена соответствуют файлам в assets/icons/banks/)
var BANK_ICONS = { tbank:'tbank', sber:'sber', alfa:'alfa', alfabank:'alfa', bks:'bks', bcs:'bks' };
function bankIconURL(broker){
  var key = (broker||'tbank').toLowerCase();
  var name = BANK_ICONS[key] || key;
  return 'icons/banks/'+name+'.svg';
}
function getAccBroker(account){
  if(!account) return 'tbank';
  var cn = account.connection_id || account.connection_name || '';
  return _connByName[cn] || 'tbank';
}
var calYear=new Date().getFullYear(),calMonth=new Date().getMonth(),calSelectedDay=null;
var posTypeFilter='all',bondTypeFilter='all';
var posSortBy='value'; // value|price|pnl|qty|name|pct
var posSortDir='desc'; // 'desc' | 'asc'
var ladderMode='visual'; // 'visual' | 'table' — режим "Лестницы облигаций"
var ladderOpen={}; // {label:true} — раскрытые бакеты в режиме "Визуально"
var _chartsFresh=false; // true = графики Аналитики уже отрисованы и не требуют перерисовки (анти-мигание)
var couponView='chart'; // 'chart' | 'table' — режим карточки "Купоны в ₽ за 12 мес."
var activeTab='overview';
var useLogos=false;
var plMode='alltime'; // 'alltime' | 'day' — общий режим P&L и плашки "Доходность" в hero-блоке
var showHints=false;
var streamerMode=false;
var posSearchQuery='';
var MONTHS_RU=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];

function fmt(v,d){if(v==null)return'\u2014';d=d||0;return v.toLocaleString('ru-RU',{minimumFractionDigits:d,maximumFractionDigits:d})+' \u20bd';}
function fmtD(s){if(!s)return'\u2014';return new Date(s).toLocaleDateString('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric'});}
function fmtDShort(s){if(!s)return'\u2014';return new Date(s).toLocaleDateString('ru-RU',{day:'2-digit',month:'short'}).replace(/\.$/,'');}
function dU(s){if(!s)return null;var d=new Date(s),n=new Date();return Math.round((new Date(d.getFullYear(),d.getMonth(),d.getDate())-new Date(n.getFullYear(),n.getMonth(),n.getDate()))/864e5);}
function dL(n){if(n==null)return'';if(n===0)return'сегодня';if(n===1)return'завтра';if(n<0)return'прошло';return 'через '+n+' дн.';}
function esc(s){return s?String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/'/g,'&#39;').replace(/</g,'&lt;').replace(/>/g,'&gt;'):''}
function fmtQty(v){if(v==null)return'0';return v%1===0?String(v):v.toFixed(2)}
function cs(){return getComputedStyle(document.body)}

var _accentPalette=['#84CC16','#93D624','#A3E635','#B8F34A','#C5F76A','#D4FA8A','#E2FDB0','#F0FED4'];

function _hexToRgb(hex){
  return {r:parseInt(hex.slice(1,3),16),g:parseInt(hex.slice(3,5),16),b:parseInt(hex.slice(5,7),16)};
}
function _rgbToHsl(r,g,b){
  r/=255;g/=255;b/=255;
  var max=Math.max(r,g,b), min=Math.min(r,g,b);
  var h=0,s=0,l=(max+min)/2;
  var d=max-min;
  if(d!==0){
    s = d/(1-Math.abs(2*l-1));
    switch(max){
      case r: h=((g-b)/d)%6; break;
      case g: h=(b-r)/d+2; break;
      case b: h=(r-g)/d+4; break;
    }
    h*=60;
    if(h<0) h+=360;
  }
  return {h:h,s:s,l:l};
}
function _hslToRgb(h,s,l){
  var c=(1-Math.abs(2*l-1))*s;
  var x=c*(1-Math.abs((h/60)%2-1));
  var m=l-c/2;
  var r1=0,g1=0,b1=0;
  if(0<=h && h<60){r1=c;g1=x;b1=0;}
  else if(60<=h && h<120){r1=x;g1=c;b1=0;}
  else if(120<=h && h<180){r1=0;g1=c;b1=x;}
  else if(180<=h && h<240){r1=0;g1=x;b1=c;}
  else if(240<=h && h<300){r1=x;g1=0;b1=c;}
  else {r1=c;g1=0;b1=x;}
  return {r:Math.round((r1+m)*255),g:Math.round((g1+m)*255),b:Math.round((b1+m)*255)};
}
function _clamp01(x){return Math.max(0,Math.min(1,x));}
function _rgbToHex(R,G,B){
  var to=function(v){return v.toString(16).padStart(2,'0');};
  return '#'+to(R)+to(G)+to(B);
}
function buildAccentPalette(hex,n){
  n=n||8;
  var rgb=_hexToRgb(hex);
  var hsl=_rgbToHsl(rgb.r,rgb.g,rgb.b);
  var out=[];
  for(var i=0;i<n;i++){
    var t=n===1?0.5:i/(n-1);
    var l=_clamp01(hsl.l+(t-0.5)*0.42);
    var s=_clamp01(Math.max(0.35,Math.min(1,hsl.s*(0.82+t*0.28))));
    var c=_hslToRgb(hsl.h,s,l);
    out.push(_rgbToHex(c.r,c.g,c.b).toUpperCase());
  }
  return out;
}
function accentColor(i){return _accentPalette[i%_accentPalette.length]||'#B8F34A';}
function accentRgba(i,a){
  var rgb=_hexToRgb(accentColor(i));
  return 'rgba('+rgb.r+','+rgb.g+','+rgb.b+','+a+')';
}

function applyPrimaryColor(hex){
  hex=(hex||'').trim();
  if(!/^#[0-9a-fA-F]{6}$/.test(hex)) return;
  hex=hex.toUpperCase();
  var r=parseInt(hex.slice(1,3),16);
  var g=parseInt(hex.slice(3,5),16);
  var b=parseInt(hex.slice(5,7),16);

  var hsl=_rgbToHsl(r,g,b);
  var hslH={h:hsl.h,s:hsl.s,l:_clamp01(hsl.l-0.10)};
  var hslP={h:hsl.h,s:hsl.s,l:_clamp01(hsl.l-0.18)};
  var rgbH=_hslToRgb(hslH.h,hslH.s,hslH.l);
  var rgbP=_hslToRgb(hslP.h,hslP.s,hslP.l);

  var lum=(0.2126*r + 0.7152*g + 0.0722*b)/255;
  var ink = lum>0.62 ? '#0B0D0E' : '#FFFFFF';

  _accentPalette=buildAccentPalette(hex,8);

  document.documentElement.style.setProperty('--accent', hex);
  document.documentElement.style.setProperty('--accent-h', _rgbToHex(rgbH.r,rgbH.g,rgbH.b).toUpperCase());
  document.documentElement.style.setProperty('--accent-p', _rgbToHex(rgbP.r,rgbP.g,rgbP.b).toUpperCase());
  document.documentElement.style.setProperty('--accent-ink', ink);
  document.documentElement.style.setProperty('--accent-rgb', r+','+g+','+b);
  document.documentElement.style.setProperty('--accent-glow', '0 0 20px rgba('+r+','+g+','+b+',.35)');
  document.documentElement.style.setProperty('--logo-glow', 'drop-shadow(0 0 8px rgba('+r+','+g+','+b+',.35))');
  document.documentElement.style.setProperty('--accent-bar', accentRgba(2,.45));
  document.documentElement.style.setProperty('--accent-bar-peak', accentRgba(4,.85));
}
function ic(name,sz){sz=sz||16;return '<i data-lucide="'+name+'" style="width:'+sz+'px;height:'+sz+'px;vertical-align:middle"></i>';}

// ── Custom dropdown (.stack-dd) — заменяет нативные <select>, чтобы можно было
//    стилизовать выпадающее меню. После init у элемента работают .value / 'change'
//    так же, как у нативного <select>.
//    Меню при открытии физически переносится в <body> (position:fixed) — это
//    обходит проблему stacking-context от backdrop-filter родительских карточек
//    в glass-теме, где иначе меню уезжает ПОД соседние блоки.
var _sddOpenEl=null; // текущий раскрытый портал-дропдаун (для репозиционирования при скролле)

// Позиционирование выпорченного меню относительно кнопки (fixed).
function _stackDDPosition(el){
  var menu=el._sddMenu, btn=el._sddBtn;
  if(!menu||!btn)return;
  var rect=btn.getBoundingClientRect();
  // сброс перед перерасчётом
  menu.style.left=''; menu.style.right=''; menu.style.top=''; menu.style.bottom='';
  menu.style.left = rect.left + 'px';
  menu.style.top  = (rect.bottom + 6) + 'px';
  menu.style.minWidth = rect.width + 'px';
  var mw = menu.getBoundingClientRect().width;
  if(rect.left + mw > window.innerWidth - 8){
    menu.style.left  = '';
    menu.style.right = (window.innerWidth - rect.right) + 'px';
  }
  var mh = menu.getBoundingClientRect().height;
  if(rect.bottom + 6 + mh > window.innerHeight - 8 && rect.top - 6 - mh > 0){
    menu.style.top    = '';
    menu.style.bottom = (window.innerHeight - rect.top + 6) + 'px';
  }
}
function _stackDDPortal(el, menu, btn){
  el._sddOrigParent = menu.parentNode;
  el._sddBtn = btn;
  document.body.appendChild(menu);
  menu.classList.add('stack-dd-menu-portal');
  // В <body> CSS-правило .stack-dd.open .stack-dd-menu не применимо — показываем явно.
  menu.style.display  = 'block';
  menu.style.position = 'fixed';
  menu.style.zIndex   = '99999';
  menu.style.animation = 'stackDDPop .14s ease-out';
  _stackDDPosition(el);
  _sddOpenEl = el;
}
function _stackDDUnportal(el, menu){
  if(el._sddOrigParent){
    menu.style.cssText = '';
    menu.classList.remove('stack-dd-menu-portal');
    el._sddOrigParent.appendChild(menu);
    el._sddOrigParent = null;
  }
  if(_sddOpenEl===el)_sddOpenEl=null;
}
function _stackDDInit(el){
  if(el._sddReady)return;el._sddReady=true;
  var btn   = el.querySelector('.stack-dd-btn');
  var label = el.querySelector('.stack-dd-label');
  var menu  = el.querySelector('.stack-dd-menu');
  if(!btn||!label||!menu)return;
  function paint(){
    var v=el.dataset.value||'';
    var found=null;
    menu.querySelectorAll('.stack-dd-item').forEach(function(it){
      var match=it.dataset.value===v;
      it.classList.toggle('active',match);
      if(match)found=it;
    });
    // Если ничего не подошло — используем placeholder из data-placeholder или первый элемент
    label.textContent = found
      ? (found.dataset.label || found.textContent.trim())
      : (el.dataset.placeholder || '');
  }
  Object.defineProperty(el,'value',{
    configurable:true,
    get:function(){return el.dataset.value||''},
    set:function(v){
      // НЕ диспатчим 'change' при programmatic set — повторяем поведение нативного <select>,
      // иначе initial render() триггерит backend-сейвы при каждой загрузке данных.
      v=String(v==null?'':v);
      el.dataset.value=v; paint();
    }
  });
  // selectedIndex=0 совместимость (для selExport, который сбрасывается после клика)
  Object.defineProperty(el,'selectedIndex',{
    configurable:true,
    get:function(){
      var v=el.dataset.value;
      var arr=Array.from(menu.querySelectorAll('.stack-dd-item'));
      for(var i=0;i<arr.length;i++)if(arr[i].dataset.value===v)return i;
      return -1;
    },
    set:function(i){
      var arr=menu.querySelectorAll('.stack-dd-item');
      if(arr[i]) el.value = arr[i].dataset.value;
      else { el.dataset.value=''; paint(); }
    }
  });
  // Меню всегда доступно через el._sddMenu (даже когда выпорчено в <body>)
  el._sddMenu = menu;
  function setOpen(state){
    var isOpen = el.classList.contains('open');
    if(state && !isOpen){
      el.classList.add('open');
      _stackDDPortal(el, menu, btn);
    } else if(!state && isOpen){
      el.classList.remove('open');
      _stackDDUnportal(el, menu);
    }
  }
  el._sddSetOpen = setOpen;

  btn.addEventListener('click',function(e){
    e.stopPropagation();
    document.querySelectorAll('.stack-dd.open').forEach(function(x){if(x!==el && x._sddSetOpen)x._sddSetOpen(false)});
    setOpen(!el.classList.contains('open'));
  });
  btn.addEventListener('keydown',function(e){
    if(e.key==='Enter'||e.key===' '){e.preventDefault();btn.click()}
    if(e.key==='Escape')setOpen(false);
  });
  menu.addEventListener('click',function(e){
    e.stopPropagation();  // не даём глобальному обработчику закрыть до выбора
    var t=e.target.closest('.stack-dd-item');if(!t)return;
    var newVal=t.dataset.value;
    setOpen(false);
    if((el.dataset.value||'')===newVal)return;
    el.dataset.value=newVal; paint();
    el.dispatchEvent(new CustomEvent('change'));
  });
  paint();
}
// Глобальный закрыватель — учитываем как .stack-dd, так и выпорченное меню в <body>
document.addEventListener('click',function(e){
  document.querySelectorAll('.stack-dd.open').forEach(function(x){
    var m=x._sddMenu;
    if(x.contains(e.target))return;
    if(m && m.contains(e.target))return;
    if(x._sddSetOpen)x._sddSetOpen(false);
  });
});
// При скролле/ресайзе НЕ закрываем меню, а перепозиционируем его относительно кнопки.
window.addEventListener('scroll',function(){ if(_sddOpenEl)_stackDDPosition(_sddOpenEl); },true);
window.addEventListener('resize',function(){ if(_sddOpenEl)_stackDDPosition(_sddOpenEl); });
function stackDDInitAll(){document.querySelectorAll('.stack-dd').forEach(_stackDDInit)}
stackDDInitAll();

var BROKER_NAMES={'tbank':'Т-Банк','bcs':'БКС'};
function defaultConnName(broker){return BROKER_NAMES[broker]||broker||'Т-Банк'}
function syncConnNameField(){
  var cb=document.getElementById('connBroker');
  var el=document.getElementById('connName');
  var tok=document.getElementById('connToken');
  var b=(cb&&cb.value)||'tbank';
  if(el) el.value=defaultConnName(b);
  if(tok) tok.placeholder=b==='bcs'?'Refresh-токен BCS (только чтение)':'API-токен';
}
(function(){
  var cb=document.getElementById('connBroker');
  if(cb) cb.addEventListener('change',syncConnNameField);
})();
function openUrl(url){pywebview.api.open_url(url)}
var _updateInProgress=false;
function _setUpdateUiState(busy,version){
  var title=busy?'Скачивание и установка...':('Доступно обновление v'+(version||'?')+' — нажмите для установки');
  ['btnUpdate','btnSettingsUpdate'].forEach(function(id){
    var el=document.getElementById(id);
    if(!el)return;
    el.disabled=!!busy;
    el.classList.toggle('updating',!!busy);
    if(id==='btnUpdate')el.title=title;
  });
}
function resetUpdateBtn(version){
  _updateInProgress=false;
  _setUpdateUiState(false,version);
}
function checkAppUpdate(){
  var button=document.getElementById('btnCheckUpdate'),status=document.getElementById('updateCheckStatus');
  button.disabled=true;status.textContent='Проверяем GitHub Releases…';
  Promise.resolve().then(function(){return pywebview.api.check_update()}).then(function(info){
    status.textContent=info.error||(info.dev_mode?'При запуске из исходников обновляйте проект через Git.':
      info.available?'Доступна версия '+info.version+'. Можно установить ниже.':'Установлена актуальная версия.');
    return loadData();
  }).catch(function(){status.textContent='Не удалось проверить обновления. Проверьте сеть и журнал приложения.';})
    .finally(function(){button.disabled=false;});
}
function startAppUpdate(){
  if(_updateInProgress)return;
  _updateInProgress=true;
  var ver=(window._lastUpdateInfo&&window._lastUpdateInfo.version)||'?';
  _setUpdateUiState(true,ver);
  setTimeout(function(){
    pywebview.api.apply_update().then(function(res){
      if(res==='no_update'){alert('Обновление недоступно');resetUpdateBtn(ver);}
      else if(res==='download_failed'){alert('Не удалось скачать или проверить обновление. Проверьте сеть, подпись издателя и журнал. Для неподписанных сборок требуется ручное обновление.');resetUpdateBtn(ver);}
      else if(res==='apply_failed'){alert('Не удалось запустить установку. Проверьте права на папку приложения и блокировку антивирусом; подробности в журнале. Приложение продолжит работу.');resetUpdateBtn(ver);}
    }).catch(function(){
      alert('Ошибка при обновлении');
      resetUpdateBtn(ver);
    });
  },50);
}
function updateTitle(name){
  var el=document.getElementById('appTitle');
  if(!el) return;
  if(name){el.innerHTML=esc(name)+' <span style="font-size:11px;font-weight:400;color:var(--muted);opacity:.5;margin-left:6px">Stack</span>'}
  else{el.textContent='Stack'}
}
function openInstr(ticker,type,figi){
  var b='https://www.tbank.ru/invest/';
  var id=ticker||figi;
  if(!id){openUrl(b+'portfolio/');return}
  if(type==='share')openUrl(b+'stocks/'+id+'/');
  else if(type==='etf')openUrl(b+'etfs/'+id+'/');
  else if(type==='currency')openUrl(b+'currencies/'+id+'/');
  else openUrl(b+'bonds/'+id+'/');
}

// Theme
(function(){if(localStorage.getItem('tbank_theme')==='light')document.body.classList.add('light')})();
// ── Тема (сегмент из 3 кнопок: light / dark / system) ──
function applyTheme(theme){
  // Снимаем "light" класс и применяем по выбору
  document.body.classList.remove('light');
  if(theme==='light'){
    document.body.classList.add('light');
  } else if(theme==='system' && window.matchMedia && window.matchMedia('(prefers-color-scheme:light)').matches){
    document.body.classList.add('light');
  }
  // В D тоже фиксируем — render() читает оттуда
  if(D) D.theme=theme;
  // Подсветка активной кнопки
  document.querySelectorAll('#themeSeg .theme-btn').forEach(function(b){
    b.classList.toggle('active', b.getAttribute('data-theme')===theme);
  });
  localStorage.setItem('tbank_theme', theme);
  saveSetting('set_theme',[theme]);
  if(D) reCharts();
}
// Backward-compat helpers
function togTheme(){
  var cur = document.body.classList.contains('light') ? 'light' : 'dark';
  applyTheme(cur==='light' ? 'dark' : 'light');
}
function updThemeBtn(){
  // По активной теме подсвечиваем нужную кнопку (вызывается из render)
  var t = (D && D.theme) || localStorage.getItem('tbank_theme') || 'system';
  document.querySelectorAll('#themeSeg .theme-btn').forEach(function(b){
    b.classList.toggle('active', b.getAttribute('data-theme')===t);
  });
}
// Обработчики кликов на сегменте
document.querySelectorAll('#themeSeg .theme-btn').forEach(function(b){
  b.addEventListener('click', function(){ applyTheme(this.getAttribute('data-theme')); });
});
document.getElementById('btnSettings').addEventListener('click',function(){
  if(activeTab==='settings'){activeTab='overview';setActiveTab(activeTab);document.querySelector('#mainTabs .tab[data-tab="overview"]').classList.add('active');this.classList.remove('active-btn');return;}
  activeTab='settings';setActiveTab(activeTab);
  document.querySelectorAll('#mainTabs .tab').forEach(function(x){x.classList.remove('active')});
  this.classList.add('active-btn');
  loadConnections();
});
document.getElementById('btnRefresh').addEventListener('click',function(){
  var btn=this;var icon=btn.querySelector('i');
  if(icon)icon.style.animation='spin 1s linear infinite';
  btn.disabled=true;
  try{pywebview.api.refresh()}catch(e){}
  // Через 5 сек перезагружаем данные и останавливаем анимацию
  setTimeout(function(){
    loadData();
    if(icon)icon.style.animation='';
    btn.disabled=false;
  },5000);
});

// ── Up-filter dropdown: open/close ────────────────────────────────────
(function(){
  var btn=document.getElementById('upFilterBtn');
  if(!btn) return;
  btn.addEventListener('click',function(e){
    e.stopPropagation();
    var fw=document.getElementById('upFilterWrap');
    if(!fw) return;
    var willOpen=!fw.classList.contains('open');
    fw.classList.toggle('open', willOpen);
    btn.setAttribute('aria-expanded', willOpen?'true':'false');
    if(willOpen) createIcons();
  });
  document.addEventListener('click',function(e){
    var fw=document.getElementById('upFilterWrap');
    if(!fw) return;
    if(!fw.contains(e.target)){
      fw.classList.remove('open');
      btn.setAttribute('aria-expanded','false');
    }
  });
})();

// ── Account dropdown: open/close ────────────────────────────────────────
document.getElementById('accDDBtn').addEventListener('click',function(e){
  e.stopPropagation();
  var dd=document.getElementById('accDD');
  var willOpen = !dd.classList.contains('open');
  dd.classList.toggle('open', willOpen);
  this.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
  if(willOpen) createIcons();
});
// Клик вне дропдауна — закрытие
document.addEventListener('click',function(e){
  var dd=document.getElementById('accDD');
  if(!dd) return;
  if(!dd.contains(e.target)){
    dd.classList.remove('open');
    var b=document.getElementById('accDDBtn'); if(b) b.setAttribute('aria-expanded','false');
  }
});
// Esc — закрыть dropdown (если открыт) и остановить дальнейшую обработку,
// чтобы не сработал глобальный Esc → window.close().
document.addEventListener('keydown',function(e){
  if(e.key==='Escape'){
    var dd=document.getElementById('accDD');
    if(dd && dd.classList.contains('open')){
      dd.classList.remove('open');
      var b=document.getElementById('accDDBtn'); if(b) b.setAttribute('aria-expanded','false');
      e.stopImmediatePropagation();
    }
  }
}, true);  // capture-фаза, чтобы перехватить ДО глобального обработчика

// ── Screenshot helper (dev-режим) ─────────────────────────────────────────
function showToast(msg, error){
  var t=document.createElement('div');
  t.style.cssText='position:fixed;bottom:24px;left:50%;transform:translateX(-50%);'+
    'padding:10px 18px;background:'+(error?'var(--red)':'var(--accent)')+
    ';color:'+(error?'#fff':'var(--accent-ink)')+
    ';border-radius:10px;font-size:13px;font-weight:700;z-index:99999;'+
    'box-shadow:0 8px 24px rgba(0,0,0,.4);font-family:var(--font);'+
    'max-width:80%;text-align:center';
  t.textContent=msg;
  document.body.appendChild(t);
  setTimeout(function(){
    t.style.transition='opacity .3s';
    t.style.opacity='0';
    setTimeout(function(){if(t.parentNode)t.remove();},300);
  },2200);
}

document.getElementById('btnScreenshot').addEventListener('click',async function(){
  var btn=this;
  if(typeof html2canvas==='undefined'){
    showToast('html2canvas не загружен',true);
    return;
  }
  // Имя файла = текущий режим + активный таб
  var name;
  if(document.body.classList.contains('simple')){
    name='simple';
  } else {
    name=activeTab||'overview'; // overview/positions/bonds/analytics/settings
  }

  btn.style.opacity='0.4';btn.disabled=true;
  // Кнопку прячем во время скриншота, чтобы её не было на самом снимке
  btn.style.visibility='hidden';

  try{
    var bg=getComputedStyle(document.body).backgroundColor;
    var canvas=await html2canvas(document.body,{
      backgroundColor:bg,
      scale:2,                  // retina-качество
      useCORS:true,
      logging:false,
      windowWidth:document.documentElement.clientWidth,
      windowHeight:document.documentElement.clientHeight,
    });
    var dataUrl=canvas.toDataURL('image/png');
    btn.style.visibility='';   // вернуть кнопку до показа toast
    var path=await pywebview.api.save_screenshot(dataUrl,name);
    showToast('✓ Скриншот сохранён: dashboard-'+name+'.png');
  } catch(e){
    btn.style.visibility='';
    console.error('Screenshot failed:',e);
    showToast('Ошибка скриншота: '+(e&&e.message||e),true);
  } finally {
    btn.style.opacity='';btn.disabled=false;
  }
});

// Hotkeys
document.addEventListener('keydown',function(e){
  if(e.target.tagName==='INPUT'||e.target.tagName==='SELECT'||e.target.tagName==='TEXTAREA')return;
  if(e.ctrlKey&&e.key==='r'){e.preventDefault();try{pywebview.api.refresh()}catch(ex){}}
  if(e.key==='Escape'){try{window.close()}catch(ex){}}
  if(e.key==='1')setActiveTab(activeTab='overview');
  if(e.key==='2')setActiveTab(activeTab='positions');
  if(e.key==='3')setActiveTab(activeTab='bonds');
  if(e.key==='4')setActiveTab(activeTab='analytics');
});

// Tabs
document.getElementById('mainTabs').addEventListener('click',function(e){var t=e.target.closest('.tab');if(!t)return;activeTab=t.getAttribute('data-tab');setActiveTab(activeTab);
  // При открытии Аналитики рисуем графики свежими данными (один раз за открытие).
  if(activeTab==='analytics'&&D){reCharts();_chartsFresh=true;createIcons();}
  else if(activeTab!=='analytics'){_chartsFresh=false;}
});
// Сброс всех фильтров вкладки "Позиции" (поиск, чипы типа, фильтр количества).
// Сортировка (posSortBy/Dir) считается пользовательской настройкой — её оставляем.
function resetPosFilters(){
  posSearchQuery=''; posTypeFilter='all'; posQtyMin=null; posQtyMax=null;
  // UI: поисковый инпут
  var se=document.getElementById('posSearch');if(se)se.value='';
  // Чипы — Все активный
  document.querySelectorAll('#posChips .chip').forEach(function(x){
    x.classList.toggle('active',x.getAttribute('data-type')==='all');
  });
  // Кнопка/попап qty-фильтра
  var qmin=document.getElementById('qtyMin');if(qmin)qmin.value='';
  var qmax=document.getElementById('qtyMax');if(qmax)qmax.value='';
  var qfw=document.getElementById('qtyFilter');
  if(qfw){qfw.classList.remove('active','open');
    var lbl=document.getElementById('qtyFilterLabel');if(lbl)lbl.textContent='Кол-во';
  }
  // Пере-применение фильтра, если данные уже загружены
  if(D&&D._lastPosArgs)applyPosFilter(D._lastPosArgs[0],D._lastPosArgs[1],D._lastPosArgs[2]);
}
function setActiveTab(tab){
  // Предыдущую активную вкладку берём из DOM, а не из глобальной activeTab —
  // обработчики клика переустанавливают activeTab ДО вызова setActiveTab.
  var prevEl=document.querySelector('#mainTabs .tab.active');
  var prev=prevEl?prevEl.getAttribute('data-tab'):null;
  if(tab!=='positions'&&prev==='positions')resetPosFilters();
  document.querySelectorAll('#mainTabs .tab').forEach(function(x){x.classList.toggle('active',x.getAttribute('data-tab')===tab)});
  document.querySelectorAll('.tab-content').forEach(function(x){x.classList.toggle('active',x.id==='tab-'+tab)});
  var bs=document.getElementById('btnSettings');if(bs)bs.classList.toggle('active-btn',tab==='settings');
  if(tab==='settings')loadConnections();
}
// Возврат на главную вкладку (Обзор) — вызывается из Python при показе окна из трея.
function goOverview(){resetPosFilters();activeTab='overview';setActiveTab('overview');try{window.scrollTo(0,0)}catch(e){}}
document.getElementById('allocChips').addEventListener('click',function(e){var c=e.target.closest('.chip');if(!c)return;allocMode=c.getAttribute('data-mode');document.querySelectorAll('#allocChips .chip').forEach(function(x){x.classList.remove('active')});c.classList.add('active');renderAllocChart()});
document.getElementById('historyChips').addEventListener('click',function(e){var c=e.target.closest('.chip');if(!c)return;historyRange=c.getAttribute('data-range');document.querySelectorAll('#historyChips .chip').forEach(function(x){x.classList.remove('active')});c.classList.add('active');renderHistoryChart()});
(function(){var lc=document.getElementById('ladderModeChips');if(lc)lc.addEventListener('click',function(e){var c=e.target.closest('.chip');if(!c)return;ladderMode=c.getAttribute('data-lmode');renderBondLadder();createIcons();});})();
(function(){var cc=document.getElementById('couponViewChips');if(cc)cc.addEventListener('click',function(e){var c=e.target.closest('.chip');if(!c)return;couponView=c.getAttribute('data-cview');cc.querySelectorAll('.chip').forEach(function(x){x.classList.toggle('active',x.getAttribute('data-cview')===couponView)});renderCouponChart();});})();
document.getElementById('calPrev').addEventListener('click',function(){calMonth--;if(calMonth<0){calMonth=11;calYear--;}calSelectedDay=null;renderCalendar()});
document.getElementById('calNext').addEventListener('click',function(){calMonth++;if(calMonth>11){calMonth=0;calYear++;}calSelectedDay=null;renderCalendar()});
var _calTodayBtn=document.getElementById('calToday');
if(_calTodayBtn) _calTodayBtn.addEventListener('click',function(){var n=new Date();calYear=n.getFullYear();calMonth=n.getMonth();calSelectedDay=null;renderCalendar()});

// Settings
document.querySelectorAll('[data-notification]').forEach(function(input){
  input.addEventListener('change',function(){
    var key=this.dataset.notification;
    if(D){D.notifications=D.notifications||{};D.notifications[key]=this.checked;}
    saveSetting('set_notification',[key,this.checked]);
  });
});
function saveNotificationThresholds(){
  var days=document.getElementById('inputOfferDays'),pct=document.getElementById('inputMovePct');
  if(!days.reportValidity()||!pct.reportValidity())return;
  if(D){D.notify_offer_days=days.valueAsNumber;D.notify_move_pct=pct.valueAsNumber;}
  saveSetting('set_notification_thresholds',[days.valueAsNumber,pct.valueAsNumber]);
}
document.getElementById('inputOfferDays').addEventListener('change',saveNotificationThresholds);
document.getElementById('inputMovePct').addEventListener('change',saveNotificationThresholds);
document.getElementById('selHorizon').addEventListener('change',function(){
  var v=parseInt(this.value);
  saveSetting('set_horizon',[v]);
});
document.getElementById('chkLogos').addEventListener('change',function(){
  useLogos=this.checked;
  saveSetting('set_use_logos',[useLogos]);
  // Мгновенно перерисовать только списки позиций, без полного render
  if(D){
    var pos=D.positions_extra||[];
    var fPos=selAcc==='all'?pos:pos.filter(function(p){return p.account_id===selAcc});
    var totAll=(D.portfolios||[]).reduce(function(s,p){return s+p.total},0);
    var _g_topPositions=document.getElementById('topPositions');if(_g_topPositions)_g_topPositions.innerHTML=renderPosList(fPos.slice().sort(function(a,b){return(b.current_value||0)-(a.current_value||0)}).slice(0,8),totAll,selAcc==='all');
    var _g_positionsList=document.getElementById('positionsList');if(_g_positionsList)_g_positionsList.innerHTML=renderPosList(fPos.slice().sort(function(a,b){return(b.current_value||0)-(a.current_value||0)}),totAll,selAcc==='all');
    createIcons();
  }
});
document.getElementById('chkAutoUpdate').addEventListener('change',function(){
  saveSetting('set_auto_update',[this.checked]);
});
document.getElementById('chkHints').addEventListener('change',function(){
  showHints=this.checked;
  saveSetting('set_show_hints',[this.checked]);
  if(D)render(D);
});
document.getElementById('chkStreamer').addEventListener('change',function(){
  streamerMode=this.checked;
  document.body.classList.toggle('streamer',streamerMode);
});
document.getElementById('selDesign').addEventListener('change',function(){
  var v=this.value;
  // Эксклюзивные классы дизайна: simple ↔ glass ↔ classic
  document.body.classList.toggle('simple', v==='simple');
  document.body.classList.toggle('glass',  v==='glass');
  if(D)D.design=v; // фиксируем в памяти, чтобы render не откатил выбор
  saveSetting('set_design',[v]);
  if(D){renderSimpleStatus(D);reCharts();}
});
function onPrimaryColorChange(v){
  try{applyPrimaryColor(v)}catch(e){}
  if(D)D.primary_color=v;
  saveSetting('set_primary_color',[v]);
  if(D){
    _chartsFresh=false;
    if(activeTab==='analytics')reCharts();
    else if(activeTab==='overview')render(D);
  }
}
document.getElementById('inputPrimaryColor').addEventListener('input',function(){
  onPrimaryColorChange(this.value);
});
document.getElementById('btnResetPrimaryColor').addEventListener('click',function(){
  var inp=document.getElementById('inputPrimaryColor');
  if(inp)inp.value=DEFAULT_PRIMARY;
  onPrimaryColorChange(DEFAULT_PRIMARY);
});
var appNameTimer=null;
document.getElementById('inputAppName').addEventListener('input',function(){
  var v=this.value;
  updateTitle(v);
  clearTimeout(appNameTimer);
  appNameTimer=setTimeout(function(){saveSetting('set_app_name',[v]);},500);
});
document.getElementById('selTheme').addEventListener('change',function(){
  var v=this.value;
  document.body.classList.remove('light');
  if(v==='light')document.body.classList.add('light');
  else if(v==='system'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme:light)').matches)document.body.classList.add('light');
  if(D)D.theme=v; // фиксируем выбор, чтобы render не откатил
  saveSetting('set_theme',[v]);
  localStorage.setItem('tbank_theme',v);
  updThemeBtn();if(D)reCharts();
});

// ── Управление подключениями ──────────────────────────────────────────────────
function loadConnections(){
  try{
    pywebview.api.get_connections().then(function(r){
      var conns=JSON.parse(r||'[]');renderConnList(conns);
    }).catch(function(){});
  }catch(e){}
}
function renderConnList(conns){
  var el=document.getElementById('connList');if(!el)return;
  if(!conns.length){el.innerHTML='<div style="font-size:12px;color:var(--muted)">Нет подключений</div>';return}
  var h='';
  conns.forEach(function(c,i){
    var broker=BROKER_NAMES[c.broker]||c.broker;
    var badge=c.enabled?'<span class="conn-badge active">Активно</span>':'<span class="conn-badge disabled">Откл.</span>';
    h+='<div class="conn-item">';
    h+='<div style="flex:1;min-width:0"><div style="font-weight:600;font-size:13px">'+esc(c.name||broker)+'</div>';
    h+='<div style="font-size:11px;color:var(--muted)">'+broker+(c.use_sandbox?' · Sandbox':'')+'</div></div>';
    h+=badge;
    if(conns.length>1){
      h+='<button onclick="connToggle('+i+')" title="'+(c.enabled?'Отключить':'Включить')+'" style="padding:4px 8px;border-radius:6px;border:1px solid var(--border);background:transparent;color:var(--muted);font-size:11px;cursor:pointer">'+
        (c.enabled?ic('pause-circle',12):ic('play-circle',12))+'</button>';
      h+='<button onclick="connRemove('+i+')" title="Удалить" style="padding:4px 8px;border-radius:6px;border:none;background:rgba(248,113,113,.12);color:var(--red);font-size:11px;cursor:pointer">'+ic('trash-2',12)+'</button>';
    }
    h+='</div>';
  });
  el.innerHTML=h;createIcons();
}
function connToggle(i){
  try{pywebview.api.toggle_connection(i).then(function(){loadConnections();showConnRestart()}).catch(settingsError)}catch(e){settingsError(e)}
}
function connRemove(i){
  if(!confirm('Удалить подключение?'))return;
  try{pywebview.api.remove_connection(i).then(function(ok){if(ok){loadConnections();showConnRestart()}else{alert('Нельзя удалить единственное подключение')}}).catch(settingsError)}catch(e){settingsError(e)}
}
function openAddConn(){
  document.getElementById('connAddForm').classList.add('open');
  document.getElementById('btnAddConn').style.display='none';
  (function(){var __e=document.getElementById('connAddError');if(__e)__e.textContent='';})();
  syncConnNameField();
  createIcons();
}
function closeAddConn(){
  document.getElementById('connAddForm').classList.remove('open');
  document.getElementById('btnAddConn').style.display='';
  document.getElementById('connName').value='';
  document.getElementById('connToken').value='';
  document.getElementById('connSandbox').checked=false;
  (function(){var __e=document.getElementById('connAddError');if(__e)__e.textContent='';})();
}
function submitAddConn(){
  var name=document.getElementById('connName').value.trim();
  var broker=document.getElementById('connBroker').value||'tbank';
  var token=document.getElementById('connToken').value.trim();
  if(!name) name=defaultConnName(broker);
  if(!token||token.length<10){(function(){var __e=document.getElementById('connAddError');if(__e)__e.textContent='Введите токен (минимум 10 символов)';})();return}
  try{
    pywebview.api.add_connection(name,broker,token,broker==='tbank'&&document.getElementById('connSandbox').checked).then(function(res){
      if(res&&res.ok){closeAddConn();loadConnections();showConnRestart()}
      else{(function(){var __e=document.getElementById('connAddError');if(__e)__e.textContent=(res&&res.error)?res.error:'Ошибка: проверьте токен';})()}
    }).catch(function(e){(function(){var __e=document.getElementById('connAddError');if(__e)__e.textContent='Ошибка: '+(e&&e.message?e.message:String(e));})()});
  }catch(e){(function(){var __e=document.getElementById('connAddError');if(__e)__e.textContent='Ошибка API';})()}
}
function showConnRestart(){
  var b=document.getElementById('connRestartBanner');
  if(b){b.style.display='flex';createIcons();}
}

function hideSkeleton(){var s=document.getElementById('skeleton'),m=document.getElementById('mainContent');if(s)s.classList.add('hidden');if(m)m.classList.remove('loading');}

function render(data){
  hideSkeleton();D=data;
  // Первичный цвет → переопределяем CSS-переменные акцента
  try{ applyPrimaryColor(data.primary_color || DEFAULT_PRIMARY); }catch(e){}
  useLogos=!!data.use_logos;
  var mode=data.show_mode||'day',ports=data.portfolios||[],pos=data.positions_extra||[],evts=data.bond_events||[],nkd=data.bond_nkd||{},ba=data.bond_analytics||[];
  if(selAcc!=='all' && !ports.some(p=>p.account_id===selAcc))selAcc='all';
  evts=selected(evts);ba=selected(ba);
  const state=document.getElementById('syncState');
  const stale=ports.filter(p=>p.stale).map(p=>p.name+' · '+(p.updated_at?new Date(p.updated_at).toLocaleString('ru-RU'):'из кэша'));
  state.textContent=[data.error?'Данные неполные. '+data.error:'',stale.length?'Устарели: '+stale.join(', '):'',data.calendar_error?'Календарь неполный. Повтор при следующем обновлении.':''].filter(Boolean).join(' · ');
  state.hidden=!state.textContent;
  if(!document.body.dataset.themed){(function(t){if(t==='light')document.body.classList.add('light');else if(t==='system'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme:light)').matches)document.body.classList.add('light');updThemeBtn()})(data.theme);document.body.dataset.themed='1';}

  // Account tabs
  // ── Account dropdown ──
  // Палитра аватарок счетов (детерминированная по индексу)
  var ACC_PALETTE = ['#4ADE80','#60A5FA','#C084FC','#FB923C','#5EEAD4','#FACC15','#F87171'];
  function _accInitials(name){
    var s=(name||'').trim();if(!s)return '?';
    var parts=s.split(/\s+/);
    if(parts.length===1)return parts[0][0].toUpperCase();
    return (parts[0][0]+parts[1][0]).toUpperCase();
  }
  function _accColor(idx){return ACC_PALETTE[idx % ACC_PALETTE.length]}

  // Текст в trigger + аватар банка
  var ddName=document.getElementById('accDDName');
  var ddSub =document.getElementById('accDDSub');
  var ddAvatar=document.getElementById('accDDAvatar');
  if(ddName && ddSub){
    if(selAcc==='all'){
      ddName.textContent='Все счета';
      var n=ports.length;
      ddSub.textContent= n+' '+(n%10===1&&n%100!==11?'счёт':(n%10>=2&&n%10<=4&&(n%100<10||n%100>=20)?'счёта':'счетов'));
      // Если все счета T-Bank — показываем T-Bank icon, иначе layers (общий)
      // "Все счета" — универсальная иконка (layers), не лого конкретного брокера.
      // Совпадает с иконкой пункта "Все счета" в выпадающем меню.
      if(ddAvatar){
        ddAvatar.classList.remove('bank');
        ddAvatar.innerHTML=ic('layers',16);
      }
    } else {
      var ap=ports.find(function(p){return p.account_id===selAcc});
      ddName.textContent= ap?ap.name:'Счёт';
      ddSub.textContent = ap?fmt(ap.total||0):'—';
      if(ddAvatar && ap){
        var brokAp=getAccBroker(ap);
        var initAp=(brokAp||'?').charAt(0).toUpperCase();
        ddAvatar.classList.add('bank');
        ddAvatar.innerHTML='<img src="'+bankIconURL(brokAp)+'" alt="bank" onerror="this.parentElement.classList.remove(\'bank\');this.parentElement.textContent=\''+initAp+'\'">';
      }
    }
  }

  // Список в меню
  var menu=document.getElementById('accDDMenu');
  if(!menu){ /* dropdown не на странице — пропускаем */ }
  else {
  var totalAll=ports.reduce(function(s,p){return s+(p.total||0)},0);
  var mh='';
  // "Все счета" — первая строка
  mh+='<div class="acc-dd-item'+(selAcc==='all'?' active':'')+'" data-acc="all">'+
      '<div class="acc-dd-item-avatar" style="background:rgba(var(--accent-rgb),.14);color:var(--accent)">'+
        ic('layers',14)+
      '</div>'+
      '<div class="acc-dd-item-info">'+
        '<div class="acc-dd-name-row">Все счета</div>'+
        '<div class="acc-dd-amount">'+fmt(totalAll)+' · '+ports.length+' '+(ports.length===1?'счёт':'счетов')+'</div>'+
      '</div>'+
      '<i data-lucide="check" class="acc-dd-check" style="width:16px;height:16px"></i>'+
      '</div>';
  if(ports.length){mh+='<div class="acc-dd-divider"></div>'}
  ports.forEach(function(p,i){
    var broker = getAccBroker(p);
    var iconSrc = bankIconURL(broker);
    var brokerInit = (broker||'?').charAt(0).toUpperCase();
    // onerror: если SVG не загрузился (нет файла в .exe-сборке, оффлайн и т.п.) —
    // <img> убираем, родительский div теряет класс .bank и показывает букву-инициал.
    mh+='<div class="acc-dd-item'+(selAcc===p.account_id?' active':'')+'" data-acc="'+esc(p.account_id)+'">'+
        '<div class="acc-dd-item-avatar bank" style="background:rgba(var(--accent-rgb),.14);color:var(--accent);font-weight:700">'+
          '<img src="'+iconSrc+'" alt="'+esc(broker)+'" onerror="this.parentElement.classList.remove(\'bank\');this.parentElement.textContent=\''+brokerInit+'\'">'+
        '</div>'+
        '<div class="acc-dd-item-info">'+
          '<div class="acc-dd-name-row" title="'+esc(p.name)+'">'+esc(p.name)+' · '+esc(p.connection_name||'')+' · '+(p.updated_at?new Date(p.updated_at).toLocaleTimeString('ru-RU'):'—')+'</div>'+
          '<div class="acc-dd-amount">'+fmt(p.total||0)+'</div>'+
        '</div>'+
        '<i data-lucide="check" class="acc-dd-check" style="width:16px;height:16px"></i>'+
        '</div>';
  });
  menu.innerHTML=mh;
  // Клики по элементам меню
  menu.onclick=function(e){
    var t=e.target.closest('.acc-dd-item');if(!t)return;
    selAcc=t.getAttribute('data-acc');_chartsFresh=false;calSelectedDay=null;
    var dd=document.getElementById('accDD');if(dd)dd.classList.remove('open');
    var ddb=document.getElementById('accDDBtn');if(ddb)ddb.setAttribute('aria-expanded','false');
    render(data);
  };
  } /* end if(menu) */

  var fPos=selAcc==='all'?pos:pos.filter(function(p){return p.account_id===selAcc});
  var fPorts=selAcc==='all'?ports:ports.filter(function(p){return p.account_id===selAcc});

  var totAll=fPorts.reduce(function(s,p){return s+p.total},0);
  var dayDelta=fPorts.reduce(function(s,p){return s+p.day_delta},0);
  var atDelta=fPorts.reduce(function(s,p){return s+p.alltime_delta},0);
  var invested=totAll-atDelta;
  var returnPct=invested>0?(atDelta/invested*100).toFixed(2):'0.00';

  var priD=plMode==='day'?dayDelta:atDelta, priL=plMode==='day'?'Сегодня':'Всё время';
  var secD=plMode==='day'?atDelta:dayDelta, secL=plMode==='day'?'Всё время':'Сегодня';
  var bbEl=document.getElementById('bigBlock');
  if(bbEl){
    bbEl.innerHTML=
      '<div class="big-row">'+
        '<button type="button" class="big-eye'+(streamerMode?' active':'')+'" id="bigEye" title="'+(streamerMode?'Показать суммы':'Скрыть суммы (режим стримера)')+'">'+
          ic(streamerMode?'eye-off':'eye',16)+
        '</button>'+
        '<div class="big-value">'+fmt(totAll)+'</div>'+
      '</div>'+
      '<div style="display:flex;align-items:baseline;gap:12px;padding-bottom:12px">'+
        '<div class="big-delta '+(priD>0?'up':priD<0?'dn':'zero')+'">'+(priD>0?'+':'')+fmt(priD)+' &middot; '+priL+'</div>'+
        '<div style="font-size:13px;color:var(--muted);cursor:pointer" id="plToggle" title="Нажмите для переключения">'+(secD>0?'+':'')+fmt(secD)+' &middot; '+secL+'</div>'+
      '</div>';
    var plt=document.getElementById('plToggle');
    if(plt)plt.onclick=function(){plMode=plMode==='day'?'alltime':'day';render(D)};
    var bEye=document.getElementById('bigEye');
    if(bEye)bEye.onclick=function(){
      streamerMode=!streamerMode;
      document.body.classList.toggle('streamer',streamerMode);
      var cs=document.getElementById('chkStreamer');if(cs)cs.checked=streamerMode;
      if(D)render(D);
    };
  }

  // Stat cards with total return
  var tNkd=0;Object.keys(nkd).forEach(function(k){if(selAcc==="all"||nkd[k].account_id===selAcc)tNkd+=nkd[k].nkd_total||0});
  var ytm=calcYTM(ba);
  var dayPct=invested>0?(dayDelta/totAll*100).toFixed(2):'0.00';
  var availTotal=fPorts.reduce(function(s,p){return s+(p.available||0)},0);
  // Hero-stats: правые плашки (Доходность / YTM / НКД)
  var heroEl=document.getElementById('heroStats');
  if(heroEl){
    // Плашка "Доходность" синхронизирована с plMode (переключатель "Сегодня / Всё время"
    // под общей суммой). Клик здесь ничего не делает — свою обводку не рисует.
    var yLabel, yVal, yCl;
    if(plMode==='alltime'){
      var atPct = invested>0?(atDelta/invested*100):0;
      yLabel = 'Доходность за всё время';
      yVal = (atPct>0?'+':'')+atPct.toFixed(2)+'%';
      yCl = atPct>0?'up':atPct<0?'dn':'';
    }else{
      var dPct = totAll>0?(dayDelta/totAll*100):0;
      yLabel = 'Доходность сегодня';
      yVal = (dPct>0?'+':'')+dPct.toFixed(2)+'%';
      yCl = dPct>0?'up':dPct<0?'dn':'';
    }
    heroEl.innerHTML=
      '<div class="hero-stat"><div class="hero-stat-label">'+yLabel+'</div><div class="hero-stat-value '+yCl+'">'+(fPorts.length?yVal:'—')+'</div></div>'+
      '<div class="hero-stat"><div class="hero-stat-label">YTM ≈ '+ba.filter(b=>Number.isFinite(b.ytm)).length+'/'+fPos.filter(p=>p.instrumentType==="bond").length+'</div><div class="hero-stat-value">'+(ytm!=null?ytm.toFixed(2)+'%':'—')+'</div></div>'+
      '<div class="hero-stat"><div class="hero-stat-label">НКД</div><div class="hero-stat-value">'+(tNkd>0?fmt(tNkd,2):'—')+'</div></div>';
  }
  var oldCards=document.getElementById('statCards');
  if(oldCards) oldCards.style.display='none';

  // Update icon in header + settings
  var ubEl=document.getElementById('btnUpdate');
  var uInfo=data.update_info||{};
  window._lastUpdateInfo=uInfo;
  if(ubEl){
    if(uInfo.available){
      ubEl.style.display='';
      if(!_updateInProgress)ubEl.title='Доступно обновление v'+(uInfo.version||'?')+' — нажмите для установки';
    }else{
      ubEl.style.display='none';
    }
  }
  var sur=document.getElementById('settingsUpdateRow');
  var suv=document.getElementById('settingsUpdateVer');
  if(sur){
    if(uInfo.available){sur.style.display='';if(suv)suv.textContent=uInfo.version||'?';}
    else sur.style.display='none';
  }

  // Screenshot button — только в dev-режиме
  var btnSc=document.getElementById('btnScreenshot');
  if(btnSc) btnSc.style.display = data.dev_mode ? '' : 'none';

  // Risk concentration (only if hints enabled)
  var rh='';
  if(showHints){var totPos=fPos.reduce(function(s,p){return s+(p.current_value||0)},0);
  if(totPos>0)fPos.forEach(function(p){var pct=(p.current_value||0)/totPos*100;if(pct>20)rh+='<div class="risk-banner">'+ic('alert-triangle',16)+' Высокая концентрация: '+esc(p.name)+' \u2014 '+pct.toFixed(1)+'% портфеля</div>'})}
  var rbEl=document.getElementById('riskBanner');if(rbEl)rbEl.innerHTML=rh;

  // Доступные средства по счетам (вкладка Обзор)
  var avWrap=document.getElementById('availableWrap');
  var avList=document.getElementById('availableList');
  var avTotal=document.getElementById('availableTotal');
  if(avWrap && avList){
    var avPortsAll=fPorts.slice().sort(function(a,b){return (b.available||0)-(a.available||0)});
    var avPorts=avPortsAll.filter(function(p){return (p.available||0)>0.5}); // прячем счета без кэша
    var totAv=avPortsAll.reduce(function(s,p){return s+(p.available||0)},0);
    if(avPorts.length){
      avWrap.style.display='';
      if(avTotal){
        var nA=avPorts.length;
        var word=(nA%10===1&&nA%100!==11)?'счёт':((nA%10>=2&&nA%10<=4&&(nA%100<10||nA%100>=20))?'счёта':'счетов');
        avTotal.innerHTML='<span class="av-count">'+nA+' '+word+'</span>· <span class="av-sum">'+fmt(totAv)+'</span>';
      }
      var avMx=Math.max.apply(null,avPorts.map(function(p){return p.available||0}).concat([1]));
      var avh='';
      avPorts.forEach(function(p){
        var av=p.available||0;
        var w=Math.max(4,av/avMx*100);
        var pct=totAv>0?(av/totAv*100):0;
        avh+='<div class="avail-row" style="--w:'+w.toFixed(1)+'%">'+
          '<span class="avail-name" title="'+esc(p.name)+'">'+esc(p.name)+' <span class="avail-pct">'+pct.toFixed(0)+'%</span></span>'+
          '<span class="avail-val">'+fmt(av)+'</span>'+
          '</div>';
      });
      avList.innerHTML=avh;
    }else{
      avWrap.style.display='none';
      avList.innerHTML='';
    }
  }

  // \u2500\u2500 Upcoming events: \u0442\u0430\u0431\u043b\u0438\u0447\u043d\u044b\u0439 \u0444\u043e\u0440\u043c\u0430\u0442 \u0441 pill-\u043c\u0435\u0442\u043a\u0430\u043c\u0438 \u0442\u0438\u043f\u043e\u0432 \u2500\u2500
  // Dropdown \u0444\u0438\u043b\u044c\u0442\u0440\u0430 \u0442\u0438\u043f\u0430 \u0441\u043e\u0431\u044b\u0442\u0438\u044f (\u0412\u0441\u0435 \u0442\u0438\u043f\u044b / \u041a\u0443\u043f\u043e\u043d / \u041e\u0444\u0435\u0440\u0442\u0430 / \u041f\u043e\u0433\u0430\u0448\u0435\u043d\u0438\u0435 / \u0414\u0438\u0432\u0438\u0434\u0435\u043d\u0434)
  var upFilterMenu=document.getElementById('upFilterMenu');
  var upFilterLabel=document.getElementById('upFilterLabel');
  var upFilterBtn=document.getElementById('upFilterBtn');
  if(upFilterMenu && upFilterLabel){
    var typesPresent={};
    evts.forEach(function(e){var d=dU(e.date);if(d!=null&&d>=0)typesPresent[e.type]=true});
    var typeLabels={amortization:'Амортизация',coupon:'\u041a\u0443\u043f\u043e\u043d',offer:'\u041e\u0444\u0435\u0440\u0442\u0430',maturity:'\u041f\u043e\u0433\u0430\u0448\u0435\u043d\u0438\u0435',dividend:'\u0414\u0438\u0432\u0438\u0434\u0435\u043d\u0434',call:'Колл-оферта'};
    var typeDots ={amortization:'var(--purple)',coupon:'var(--blue)',offer:'var(--orange)',call:'var(--orange)',maturity:'var(--purple)',dividend:'var(--teal)'};
    var cur=(D.upType||'all');
    upFilterLabel.textContent = cur==='all' ? '\u0412\u0441\u0435 \u0442\u0438\u043f\u044b' : (typeLabels[cur]||cur);
    var mh='';
    mh+='<div class="up-filter-item'+(cur==='all'?' active':'')+'" data-utype="all">'+
        '<i data-lucide="layers" style="width:12px;height:12px;color:var(--muted)"></i>'+
        '<span>\u0412\u0441\u0435 \u0442\u0438\u043f\u044b</span>'+
        '<i data-lucide="check" class="up-filter-item-check" style="width:14px;height:14px"></i>'+
        '</div>';
    Object.keys(typesPresent).forEach(function(t){
      mh+='<div class="up-filter-item'+(cur===t?' active':'')+'" data-utype="'+t+'">'+
          '<span class="up-filter-dot" style="background:'+(typeDots[t]||'var(--blue)')+'"></span>'+
          '<span>'+(typeLabels[t]||t)+'</span>'+
          '<i data-lucide="check" class="up-filter-item-check" style="width:14px;height:14px"></i>'+
          '</div>';
    });
    upFilterMenu.innerHTML=mh;
    upFilterMenu.onclick=function(e){var it=e.target.closest('.up-filter-item');if(!it)return;
      D.upType=it.getAttribute('data-utype');
      var fw=document.getElementById('upFilterWrap');if(fw)fw.classList.remove('open');
      if(upFilterBtn) upFilterBtn.setAttribute('aria-expanded','false');
      render(D);
    };
  }

  var upTypeFilter=(D.upType||'all');
  var futEvts=evts.filter(function(e){
    var d=dU(e.date);if(d==null||d<0)return false;
    return upTypeFilter==='all'?true:e.type===upTypeFilter;
  }).slice(0,6);

  var uw=document.getElementById('upcomingWrap'),ul=document.getElementById('upcomingList');
  if(ul && futEvts.length){
    if(uw)uw.style.display='';
    var uh='';
    var pillCls={amortization:'pill-maturity',coupon:'pill-coupon',offer:'pill-offer',call:'pill-offer',maturity:'pill-maturity',dividend:'pill-dividend'};
    var dotColor={amortization:'var(--purple)',coupon:'var(--blue)',offer:'var(--orange)',call:'var(--orange)',maturity:'var(--purple)',dividend:'var(--teal)'};
    var typeLabel={amortization:'Амортизация',coupon:'\u041a\u0443\u043f\u043e\u043d',offer:'\u041e\u0444\u0435\u0440\u0442\u0430',maturity:'\u041f\u043e\u0433\u0430\u0448\u0435\u043d\u0438\u0435',dividend:'\u0414\u0438\u0432\u0438\u0434\u0435\u043d\u0434',call:'Колл-оферта'};
    futEvts.forEach(function(e){
      var d=dU(e.date),dl=dL(d);
      var amt=e.amount||e.amount_est||0;var total=amt*(e.qty||1);
      var eType=e.type==='dividend'?'share':'bond';
      var dot=dotColor[e.type]||'var(--blue)';
      var pcls=pillCls[e.type]||'pill-coupon';
      var lbl=typeLabel[e.type]||e.type;
      uh+='<div class="overview-row" onclick="openInstr(\''+(esc(e.ticker)||esc(e.isin))+'\',\''+eType+'\',\''+esc(e.figi||'')+'\')">'+
        '<div class="overview-date"><span class="overview-date-day">'+fmtDShort(e.date)+'</span><span class="overview-date-rel">'+(dl||'')+'</span></div>'+
        '<div class="overview-instr"><span class="overview-evt-dot" style="background:'+dot+'"></span><div class="overview-instr-text"><div class="overview-instr-name">'+esc(e.name)+'</div></div></div>'+
        '<div><span class="pill '+pcls+'">'+lbl+'</span></div>'+
        '<div class="num">'+(total>0?eventMoney(total,e):'\u2014')+'</div>'+
        '</div>';
    });
    ul.innerHTML=uh;
  } else if(ul) {
    ul.innerHTML='<div class="empty" style="padding:24px;color:var(--muted);font-size:13px">\u041d\u0435\u0442 \u0441\u043e\u0431\u044b\u0442\u0438\u0439</div>';
  }

  // \u2500\u2500 Top positions: \u0442\u0430\u0431\u043b\u0438\u0447\u043d\u044b\u0439 \u0444\u043e\u0440\u043c\u0430\u0442 \u0441 \u0446\u0432\u0435\u0442\u043d\u043e\u0439 \u0438\u043a\u043e\u043d\u043a\u043e\u0439 \u0442\u0438\u043f\u0430 \u2500\u2500
  var _simple=document.body.classList.contains('simple');
  var sorted;
  if(_simple){
    // В simple — фильтр по количеству + сортировка по выбранному критерию
    var sbase=fPos.slice();
    if(posQtyMin!=null)sbase=sbase.filter(function(p){return (p.qty||0)>=posQtyMin});
    if(posQtyMax!=null)sbase=sbase.filter(function(p){return (p.qty||0)<=posQtyMax});
    sorted=sortPositions(sbase,0);
  }else{
    sorted=fPos.slice().sort(function(a,b){return(b.current_value||0)-(a.current_value||0)});
  }
  // В simple показываем ВСЕ позиции (без ограничения top-6).
  var topItems=_simple?sorted:sorted.slice(0,6);
  var totPosVal=sorted.reduce(function(s,p){return s+(p.current_value||0)},0);
  var th='';
  if(!topItems.length){
    th='<div class="empty" style="padding:24px;color:var(--muted);font-size:13px">\u041d\u0435\u0442 \u043f\u043e\u0437\u0438\u0446\u0438\u0439</div>';
  } else {
    topItems.forEach(function(p){
      var dval=plMode==='day'?(p.day_delta||0):(p.alltime_delta||p.day_delta||0);
      var dpct=p.current_value>0?(dval/p.current_value*100):0;
      var cl=dval>0?'up':dval<0?'dn':'';
      var sign=dval>0?'+':'';
      var it=p.instrumentType||'other';
      var icCls={bond:'bond',share:'share',etf:'etf',currency:'currency'}[it]||'other';
      var subParts=[];
      if(p.qty)subParts.push(fmtQty(p.qty)+' \u0448\u0442.');
      if(selAcc==='all'&&p.account_name)subParts.push(esc(p.account_name));
      var sub=subParts.join(' \u00b7 ');
      // Иконка: всегда lucide-иконка как фон. Если useLogos+logo_url — img поверх,
      // при ошибке загрузки картинки — просто this.remove(), останется lucide.
      var iconHtml='<div class="overview-instr-icon '+icCls+'" style="position:relative">'+
        ic(LI[it]||'circle',14);
      if(useLogos&&p.logo_url){
        iconHtml+='<img src="'+esc(p.logo_url)+'" style="position:absolute;inset:0;width:100%;height:100%;border-radius:inherit;background:var(--bg2)" onerror="this.remove()">';
      }
      iconHtml+='</div>';
      th+='<div class="overview-row" onclick="openInstr(\''+(esc(p.ticker)||esc(p.isin))+'\',\''+it+'\',\''+esc(p.figi||'')+'\')">'+
        '<div class="overview-instr">'+iconHtml+'<div class="overview-instr-text"><div class="overview-instr-name">'+esc(p.name)+'</div><div class="overview-instr-sub">'+sub+'</div></div></div>'+
        '<div class="num">'+fmt(p.current_value||0)+'</div>'+
        '<div><div class="num '+cl+'">'+(dval!==0?sign+fmt(dval):'\u2014')+'</div>'+(dval!==0?'<div class="overview-pnl-pct '+cl+'">'+sign+dpct.toFixed(2)+'%</div>':'')+'</div>'+
        '</div>';
    });
  }
  var tpEl=document.getElementById('topPositions');if(tpEl)tpEl.innerHTML=th;
  // \u041b\u0438\u043d\u043a\u0438 "\u0421\u043c\u043e\u0442\u0440\u0435\u0442\u044c \u0432\u0441\u0435" / "\u041a\u0430\u043b\u0435\u043d\u0434\u0430\u0440\u044c"
  var tpL=document.getElementById('topPosLink');
  if(tpL)tpL.onclick=function(e){e.preventDefault();activeTab='positions';setActiveTab(activeTab)};
  var ucL=document.getElementById('upcomingLink');
  if(ucL)ucL.onclick=function(e){e.preventDefault();activeTab='bonds';setActiveTab(activeTab)};

  D._lastPosArgs=[fPos.slice(),totAll,selAcc==='all'];
  renderPosTab(fPos,totAll,selAcc==='all');
  // Фильтруем события облигаций по FIGI позиций выбранного счёта
  var fEvts=evts;
  if(selAcc!=='all'){
    var accFigis={};fPos.forEach(function(p){if(p.figi)accFigis[p.figi]=true});
    fEvts=evts.filter(function(e){return accFigis[e.figi]});
  }
  renderBondsTab(fEvts,nkd);
  renderCalendar(fEvts);
  setActiveTab(activeTab); // восстанавливаем активную вкладку
  // Графики Аналитики рисуем только при ОТКРЫТИИ вкладки (см. обработчик #mainTabs).
  // Пока вкладка открыта, авто-refresh их НЕ перерисовывает — иначе инфографика мигает.
  if(activeTab==='analytics'){ if(!_chartsFresh){reCharts();_chartsFresh=true;} }
  else { _chartsFresh=false; }
  renderAnalyticsCards(fPos,ytm,tNkd);
  renderMovers(fPos);
  // Sync settings UI
  document.querySelectorAll('[data-notification]').forEach(function(input){input.checked=!!(data.notifications||{})[input.dataset.notification];});
  [['inputOfferDays','notify_offer_days'],['inputMovePct','notify_move_pct']].forEach(function(pair){
    var input=document.getElementById(pair[0]);if(input!==document.activeElement)input.value=data[pair[1]];
  });
  var cl=document.getElementById('chkLogos');if(cl)cl.checked=useLogos;
  var cau=document.getElementById('chkAutoUpdate');if(cau)cau.checked=!!(data.auto_update!==false);
  var ch2=document.getElementById('chkHints');if(ch2){showHints=!!(data.show_hints);ch2.checked=showHints}
  var cs2=document.getElementById('chkStreamer');if(cs2)cs2.checked=streamerMode;
  var st=document.getElementById('selTheme');if(st)st.value=data.theme||'system';
  var sd=document.getElementById('selDesign');var design=data.design||'classic';
  if(sd)sd.value=design;
  document.body.classList.toggle('simple',design==='simple');
  document.body.classList.toggle('glass', design==='glass');
  renderSimpleStatus(data);
  var sh=document.getElementById('selHorizon');if(sh)sh.value=String(data.bond_horizon_days||365);
  var an=document.getElementById('inputAppName');if(an&&!an.matches(':focus'))an.value=data.app_name||'';
  updateTitle(data.app_name||'');
  var pc=document.getElementById('inputPrimaryColor');if(pc&&!pc.matches(':focus'))pc.value=data.primary_color||DEFAULT_PRIMARY;
  var av=document.getElementById('appVersion');if(av)av.textContent=(data.app_brand||'Stack')+' v'+(data.app_version||'?');
  var si=document.getElementById('settingsInfo');if(si)si.textContent='Последнее обновление: '+(data.last_update||'\u2014');
  // Relative time
  const stamps=fPorts.map(p=>Date.parse(p.updated_at)).filter(Number.isFinite);
  _lastUpdateTs=stamps.length ? Math.min(...stamps) : null;
  _origUpdateTitle=_lastUpdateTs?new Date(_lastUpdateTs).toLocaleString('ru-RU'):data.last_update||'—';
  var luEl=document.getElementById('lastUpdate');if(luEl)luEl.textContent=_origUpdateTitle;
  updateRelativeTime();
  createIcons();
}

function reCharts(){if(typeof Chart==='undefined')return;renderAllocChart();renderCouponChart();renderAccountChart();renderCurrencyChart();renderBondLadder();}

function renderSimpleStatus(data){
  var el=document.getElementById('simpleStatus');if(!el)return;
  var ports=data.portfolios||[];
  var fPorts=selAcc==='all'?ports:ports.filter(function(p){return p.account_id===selAcc});
  var totAll=fPorts.reduce(function(s,p){return s+(p.total||0)},0);
  var dayDelta=fPorts.reduce(function(s,p){return s+(p.day_delta||0)},0);
  var atDelta=fPorts.reduce(function(s,p){return s+(p.alltime_delta||0)},0);
  var invested=totAll-atDelta;
  var dayPct=totAll>0?(dayDelta/totAll*100):0;
  var clD=dayDelta>0?'up':dayDelta<0?'dn':'zero';
  var clA=atDelta>0?'up':atDelta<0?'dn':'zero';
  var sD=dayDelta>0?'+':'';var sA=atDelta>0?'+':'';
  el.innerHTML='<span>СЕГОДНЯ <b class="'+clD+'">'+sD+fmt(dayDelta)+' &middot; '+sD+dayPct.toFixed(2)+'%</b></span>'+
    '<span class="sep">|</span>'+
    '<span>ВСЁ ВРЕМЯ <b class="'+clA+'">'+sA+fmt(atDelta)+'</b></span>'+
    '<span class="sep">|</span>'+
    '<span>ИТОГО <b>'+fmt(totAll)+'</b></span>';
  var fu=document.getElementById('simpleFooterUpdate');
  if(fu)fu.textContent='Последнее обновление: '+(data.last_update||'—');
  var fc=document.getElementById('simpleFooterConn');
  if(fc)fc.textContent=data.error?'Данные неполные':data.calendar_error?'Календарь неполный':'Подключено';
  if(fc)fc.style.color=data.error?'var(--red)':'var(--green)';
}

// Нормализованный ключ для склейки одинаковых бумаг разных брокеров.
// - валюты: RUB000UTSTOM (Т-Банк) и RUB (БКС) → одинаковый ключ CUR:RUB
// - акции/ETF: SBER у Т-Банк и SBER у БКС → одинаковый ключ TICK:SBER (даже если названия разные)
// - облигации: одинаковый ISIN → одинаковый ключ ISIN:XXX
function posMergeKey(p){
  var it=(p.instrumentType||'').toLowerCase();
  var ticker=(p.ticker||'').toUpperCase().trim();
  var isin=(p.isin||'').toUpperCase().trim();
  var figi=(p.figi||'').toUpperCase().trim();
  var name=(p.name||'').toLowerCase().trim();
  if(it==='currency'){
    if(ticker==='RUB'||ticker==='SUR'||ticker==='RUR'||isin==='RUB000UTSTOM'||figi==='RUB000UTSTOM'||isin.indexOf('RUB000')===0||figi.indexOf('RUB000')===0||name==='российский рубль'||name==='рубль'||name==='rub')return 'CUR:RUB';
    if(ticker==='USD'||isin.indexOf('USD000')===0||figi.indexOf('USD000')===0||name==='доллар сша'||name==='usd')return 'CUR:USD';
    if(ticker==='EUR'||isin.indexOf('EUR')===0||figi.indexOf('EUR_')===0||name==='евро'||name==='eur')return 'CUR:EUR';
    if(ticker==='CNY'||isin.indexOf('CNY')===0||name==='китайский юань'||name==='cny')return 'CUR:CNY';
    if(ticker==='HKD'||name==='гонконгский доллар'||name==='hkd')return 'CUR:HKD';
    return 'CUR:'+(ticker||isin||name);
  }
  // Не-валюта: тикер важнее (SBER=SBER независимо от isin), затем ISIN, затем FIGI
  if(ticker)return 'TICK:'+ticker;
  if(isin)return 'ISIN:'+isin;
  if(figi)return 'FIGI:'+figi;
  return 'N:'+name;
}
// Русское название валюты для UI (когда мержим RUB000UTSTOM + RUB → показываем «Рубли»).
var _CUR_NAMES={RUB:'Рубли',USD:'Доллары США',EUR:'Евро',CNY:'Юани',HKD:'Гонконгский доллар'};
function mergePositions(positions){
  var byKey={};
  positions.forEach(function(p){
    var key=posMergeKey(p);
    if(!byKey[key]){
      byKey[key]={instrumentType:p.instrumentType,name:p.name,isin:p.isin,figi:p.figi,ticker:p.ticker,logo_url:p.logo_url,qty:0,current_price:p.current_price,current_value:0,day_delta:0,alltime_delta:0,accounts:[],_key:key};
    }
    var b=byKey[key];
    b.qty+=p.qty||0;
    b.current_value+=(p.current_value||0);
    b.day_delta+=(p.day_delta||0);
    b.alltime_delta+=(p.alltime_delta||0);
    // Выбираем "лучшее" имя: если у первой позиции длинное клиентское имя ("Российский рубль")
    // и есть более короткое — предпочтём короткое (устойчивее к разнице брокеров).
    if(p.name && (!b.name || (p.name.length<b.name.length && p.name.length>=2))) b.name=p.name;
    // Заполняем недостающие идентификаторы из других брокеров
    if(!b.ticker && p.ticker) b.ticker=p.ticker;
    if(!b.isin && p.isin) b.isin=p.isin;
    if(!b.figi && p.figi) b.figi=p.figi;
    if(!b.logo_url && p.logo_url) b.logo_url=p.logo_url;
    if(p.account_name&&b.accounts.indexOf(p.account_name)<0)b.accounts.push(p.account_name);
  });
  // Пост-обработка: для валют показываем русское имя, для акций/etf — короткий тикер как fallback.
  Object.values(byKey).forEach(function(b){
    if((b.instrumentType||'').toLowerCase()==='currency'){
      var code=(b._key||'').replace('CUR:','');
      if(_CUR_NAMES[code]) b.name=_CUR_NAMES[code];
      if(!b.ticker) b.ticker=code;
    }
  });
  return Object.values(byKey);
}

function renderPosList(positions,totAll,showAcc){
  if(!positions.length)return'<div class="empty">Нет позиций</div>';
  var list=showAcc?mergePositions(positions):positions;
  var h='';list.forEach(function(p){
    var d=plMode==='day'?(p.day_delta||0):(p.alltime_delta||p.day_delta||0),cl=d>0?'up':d<0?'dn':'zero',si=d>0?'+':'',it=p.instrumentType||'other';
    var icCls={bond:'bond',share:'share',etf:'etf',currency:'currency'}[it]||'other';
    var isin=p.isin||'';
    var accStr='';
    if(showAcc&&p.accounts&&p.accounts.length>0){accStr=' \u00b7 '+p.accounts.join(' \u2022 ');}
    var figi=p.figi||'',logo=p.logo_url||'',ticker=p.ticker||isin;
    var dpct=p.current_value>0?(d/p.current_value*100):0;
    var subParts=[];if(ticker)subParts.push(esc(ticker));if(p.qty)subParts.push(fmtQty(p.qty)+' шт.');
    if(showAcc&&p.accounts&&p.accounts.length>0)subParts.push(p.accounts.join(' • '));
    else if(showAcc&&p.account_name)subParts.push(esc(p.account_name));
    var sub=subParts.join(' · ');
    var iconHtml='<div class="overview-instr-icon '+icCls+'" style="position:relative">'+ic(LI[it]||'circle',14);
    if(useLogos&&logo){iconHtml+='<img src="'+esc(logo)+'" style="position:absolute;inset:0;width:100%;height:100%;border-radius:inherit;background:var(--bg2)" onerror="this.remove()">'}
    iconHtml+='</div>';
    h+='<div class="overview-row" onclick="openInstr(\''+ticker+'\',\''+it+'\',\''+figi+'\')">'+
       '<div class="overview-instr">'+iconHtml+'<div class="overview-instr-text"><div class="overview-instr-name">'+esc(p.name)+'</div><div class="overview-instr-sub">'+sub+'</div></div></div>'+
       '<div class="num">'+fmt(p.current_value||0)+'</div>'+
       '<div><div class="num '+cl+'">'+(d!==0?si+fmt(d):'—')+'</div>'+(d!==0?'<div class="overview-pnl-pct '+cl+'">'+si+dpct.toFixed(2)+'%</div>':'')+'</div>'+
       '</div>';
  });
  return h;
}
// (legacy-разметка .pos-item полностью заменена выше на .overview-row)

function sortPositions(list,totAll){
  var s=posSortBy, asc=posSortDir==='asc';
  function key(p){
    if(s==='price')return p.current_price||0;
    if(s==='pnl')return plMode==='day'?(p.day_delta||0):(p.alltime_delta||0);
    if(s==='pnlpct'){var d=plMode==='day'?(p.day_delta||0):(p.alltime_delta||0);return p.current_value>0?d/p.current_value:0;}
    if(s==='qty')return p.qty||0;
    return p.current_value||0; // value, pct
  }
  return list.slice().sort(function(a,b){
    if(s==='name'){var r=(a.name||'').localeCompare(b.name||'');return asc?r:-r;}
    var ka=key(a),kb=key(b);
    return asc?(ka-kb):(kb-ka);
  });
}

function renderPosTab(positions,totAll,showAcc){
  // Сохраняем для поиска и сортировки
  if(D){D._lastPosData=positions;D._lastTotAll=totAll;D._lastShowAcc=showAcc;D._lastPosArgs=[positions,totAll,showAcc]}
  var types=[];positions.forEach(function(p){var t=p.instrumentType||'other';if(types.indexOf(t)<0)types.push(t)});
  var ch='<div class="chip active" data-type="all">Все</div>';types.forEach(function(t){ch+='<div class="chip" data-type="'+t+'">'+(TM[t]||t)+'</div>'});
  var ce=document.getElementById('posChips');
  if(ce){
    ce.innerHTML=ch;
    ce.onclick=function(e){var c=e.target.closest('.chip');if(!c)return;posTypeFilter=c.getAttribute('data-type');ce.querySelectorAll('.chip').forEach(function(x){x.classList.toggle('active',x.getAttribute('data-type')===posTypeFilter)});applyPosFilter(positions,totAll,showAcc);createIcons()};
    ce.querySelectorAll('.chip').forEach(function(x){x.classList.toggle('active',x.getAttribute('data-type')===posTypeFilter)});
  }
  var ss=document.getElementById('posSort');
  if(ss){
    ss.value=posSortBy;
    ss.onchange=function(){posSortBy=this.value;posSortDir='desc';applyPosFilter(positions,totAll,showAcc);createIcons()};
  }
  // Восстанавливаем поиск
  var se=document.getElementById('posSearch');if(se&&!se.matches(':focus'))se.value=posSearchQuery;
  applyPosFilter(positions,totAll,showAcc);
}
function applyPosFilter(positions,totAll,showAcc){
  var f=posTypeFilter==='all'?positions:positions.filter(function(p){return p.instrumentType===posTypeFilter});
  // Поиск
  if(posSearchQuery){var q=posSearchQuery;f=f.filter(function(p){return(p.name||'').toLowerCase().indexOf(q)>=0||(p.ticker||'').toLowerCase().indexOf(q)>=0||(p.isin||'').toLowerCase().indexOf(q)>=0||(p.figi||'').toLowerCase().indexOf(q)>=0})}
  // Фильтр по количеству (от/до)
  if(posQtyMin!=null)f=f.filter(function(p){return(p.qty||0)>=posQtyMin});
  if(posQtyMax!=null)f=f.filter(function(p){return(p.qty||0)<=posQtyMax});
  // Мёрджим по счетам ПЕРЕД сортировкой, затем сортируем смёрдженный список
  var merged=showAcc?mergePositions(f):f;
  var sorted=sortPositions(merged,totAll);
  var grandTotal=sorted.reduce(function(s,p){return s+(p.current_value||0)},0);
  var plEl=document.getElementById('positionsList');if(plEl)plEl.innerHTML=renderPositionsRows(sorted,grandTotal);
  // Подсветка активной колонки + стрелка направления (↑ asc / ↓ desc)
  document.querySelectorAll('.pos-table-head .sort-col').forEach(function(s){
    var active=s.getAttribute('data-sort')===posSortBy;
    s.classList.toggle('active',active);
    var ind=s.querySelector('.sort-ind');
    if(ind)ind.textContent = active ? (posSortDir==='asc'?'↑':'↓') : '⇅';
  });
  // Футер: Итого | P&L | Экспорт
  var tEl=document.getElementById('posTotals');
  if(tEl&&sorted.length>0){
    var tPnl=sorted.reduce(function(s,p){return s+(plMode==='day'?(p.day_delta||0):(p.alltime_delta||0))},0);
    var pCl=tPnl>0?'up':tPnl<0?'dn':'';
    tEl.style.display='';
    var tv=document.getElementById('pfTotalVal');if(tv)tv.textContent=fmt(grandTotal);
    var tc=document.getElementById('pfTotalCount');if(tc)tc.textContent='('+sorted.length+' шт.)';
    var pp=document.getElementById('pfPnl');if(pp){pp.className='pf-pnl '+pCl;pp.textContent='P&L: '+(tPnl>0?'+':'')+fmt(tPnl);}
  }else if(tEl){tEl.style.display='none'}
}

// 5-колоночный рендер строк позиций (Инструмент · Стоимость · Доля · P&L · P&L %)
function renderPositionsRows(list,grandTotal){
  if(!list.length)return'<div class="empty" style="padding:28px;text-align:center;color:var(--muted);font-size:13px">Нет позиций</div>';
  var h='';
  list.forEach(function(p){
    var dval=plMode==='day'?(p.day_delta||0):(p.alltime_delta||p.day_delta||0);
    var dpct=p.current_value>0?(dval/p.current_value*100):0;
    var cl=dval>0?'up':dval<0?'dn':'muted';
    var sign=dval>0?'+':'';
    var share=grandTotal>0?(p.current_value/grandTotal*100):0;
    var it=p.instrumentType||'other';
    var icCls={bond:'bond',share:'share',etf:'etf',currency:'currency'}[it]||'other';
    var isin=p.isin||'',figi=p.figi||'',logo=p.logo_url||'',ticker=p.ticker||isin;
    var subParts=[];
    if(ticker)subParts.push(esc(ticker));
    if(p.qty)subParts.push(fmtQty(p.qty)+' шт.');
    // Счета, в которых есть бумага (при просмотре "Все счета" — после mergePositions)
    if(p.accounts&&p.accounts.length)subParts.push(p.accounts.map(esc).join(' • '));
    else if(p.account_name)subParts.push(esc(p.account_name));
    var sub=subParts.join(' · ');
    // Бейдж типа инструмента рядом с количеством
    var typeBadge=TYPE_SHORT[it]?'<span class="pos-type-badge '+icCls+'">'+TYPE_SHORT[it]+'</span>':'';
    var iconHtml='<div class="pos-instr-icon '+icCls+'">'+ic(LI[it]||'circle',16);
    if(useLogos&&logo){iconHtml+='<img src="'+esc(logo)+'" style="position:absolute;inset:0;width:100%;height:100%;border-radius:inherit;background:var(--bg2)" onerror="this.remove()">'}
    iconHtml+='</div>';
    h+='<div class="pos-row pos-cols" onclick="openInstr(\''+ticker+'\',\''+it+'\',\''+figi+'\')">'+
        '<div class="pos-instr">'+iconHtml+'<div class="pos-instr-text"><div class="pos-instr-name">'+esc(p.name)+'</div><div class="pos-instr-sub">'+sub+typeBadge+'</div></div></div>'+
        '<div class="num">'+fmt(p.current_value||0)+'</div>'+
        '<div class="num muted col-share">'+share.toFixed(2)+'%</div>'+
        '<div class="num '+cl+'">'+(dval!==0?sign+fmt(dval):'—')+'</div>'+
        '<div class="num '+cl+' col-pnlpct">'+(dval!==0?sign+dpct.toFixed(2)+'%':'—')+'</div>'+
      '</div>';
  });
  return h;
}

function renderBondsTab(events,nkd){
  var chipH='<div class="chip active" data-btype="all">Все</div><div class="chip" data-btype="coupon">'+ic('coins',12)+' Купоны</div><div class="chip" data-btype="dividend">'+ic('banknote',12)+' Дивиденды</div><div class="chip" data-btype="offer">'+ic('alert-triangle',12)+' Оферты</div><div class="chip" data-btype="amortization">Амортизация</div><div class="chip" data-btype="maturity">'+ic('circle-check',12)+' Погашения</div>';
  var bce=document.getElementById('bondChips');
  if(bce){
    bce.innerHTML=chipH;
    bce.onclick=function(e){var c=e.target.closest('.chip');if(!c)return;bondTypeFilter=c.getAttribute('data-btype');bce.querySelectorAll('.chip').forEach(function(x){x.classList.toggle('active',x.getAttribute('data-btype')===bondTypeFilter)});fillBonds(events,bondTypeFilter);createIcons()};
    bce.querySelectorAll('.chip').forEach(function(x){x.classList.toggle('active',x.getAttribute('data-btype')===bondTypeFilter)});
  }
  fillBonds(events,bondTypeFilter);
}

function fillBonds(events,typeFilter){
  var filtered=(typeFilter==='all'?events:events.filter(function(e){
    if(typeFilter==='offer')return e.type==='offer'||e.type==='call';
    return e.type===typeFilter;
  })).filter(function(e){var d=dU(e.date);return d!=null&&d>=0});

  var listEl=document.getElementById('bondsList');
  if(!listEl) return;
  if(!filtered.length){listEl.innerHTML='<div class="empty" style="padding:40px;text-align:center;color:var(--muted)">Нет событий по фильтру</div>';return}

  var byDate={};
  filtered.forEach(function(e){
    if(!e.date)return;
    var d=new Date(e.date);
    var k=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
    if(!byDate[k])byDate[k]={date:e.date,items:[]};
    byDate[k].items.push(e);
  });

  var groups=Object.keys(byDate).sort();
  var shownLimit=D._bondShownGroups||6;
  var allGroups=groups.length;
  groups=groups.slice(0,shownLimit);

  var pillCls={amortization:'pill-maturity',coupon:'pill-coupon',offer:'pill-offer',call:'pill-offer',maturity:'pill-maturity',dividend:'pill-dividend'};
  var dotColor={amortization:'var(--purple)',coupon:'var(--blue)',offer:'var(--orange)',call:'var(--orange)',maturity:'var(--purple)',dividend:'var(--teal)'};
  var typeLabel={amortization:'Амортизация',coupon:'Купон',offer:'Оферта',maturity:'Погашение',dividend:'Дивиденд',call:'Колл-оферта'};
  var WEEKDAYS=['воскресенье','понедельник','вторник','среда','четверг','пятница','суббота'];
  var MONTHS=['янв','фев','мар','апр','мая','июн','июл','авг','сен','окт','ноя','дек'];

  var h='';
  groups.forEach(function(k){
    var g=byDate[k];var dt=new Date(g.date);
    var dateLabel=dt.getDate()+' '+MONTHS[dt.getMonth()];
    var weekday=WEEKDAYS[dt.getDay()];
    var n=g.items.length;
    var sumStr=eventSum(g.items);
    var nWord=n%10===1&&n%100!==11?'событие':(n%10>=2&&n%10<=4&&(n%100<10||n%100>=20)?'события':'событий');
    h+='<div class="evt-group-head"><span class="evt-group-head-date">'+dateLabel+', <span style="color:var(--muted);font-weight:500">'+weekday+'</span></span><span class="evt-group-head-meta">'+n+' '+nWord+' &middot; '+sumStr+'</span></div>';
    g.items.forEach(function(e){
      var amt=(e.amount||e.amount_est||0)*(e.qty||1);
      var pcls=pillCls[e.type]||'pill-coupon';
      var dot=dotColor[e.type]||'var(--blue)';
      var lbl=typeLabel[e.type]||e.type;
      var rate='';
      if(e.type==='offer'||e.type==='call'){rate=fmtD(e.date);}
      else if(e.amount&&e.face_value){rate=(e.amount/e.face_value*100).toFixed(2)+'%';}
      var eType=e.type==='dividend'?'share':'bond';
      var isin=e.isin||e.figi||'';
      h+='<div class="evt-row" onclick="openInstr(\''+(esc(e.ticker)||esc(e.isin))+'\',\''+eType+'\',\''+esc(e.figi||'')+'\')">'+
         '<span class="evt-row-dot" style="background:'+dot+'"></span>'+
         '<div class="evt-row-info">'+
           '<div class="evt-row-name">'+esc(e.name)+'</div>'+
           '<div class="evt-row-isin">'+esc(isin)+(e.qty?' &middot; '+lbl+' '+fmtQty(e.qty):'')+'</div>'+
         '</div>'+
         '<span class="pill '+pcls+'">'+lbl+'</span>'+
         '<span class="evt-row-rate">'+rate+'</span>'+
         '<span class="evt-row-amt">'+(amt>0?eventMoney(amt,e):'—')+'</span>'+
         '<i data-lucide="chevron-right" class="evt-row-chev" style="width:14px;height:14px"></i>'+
         '</div>';
    });
  });

  if(allGroups>shownLimit){
    h+='<button class="evt-show-more" id="bondsShowMore">Показать ещё события <i data-lucide="chevron-down" style="width:14px;height:14px"></i></button>';
  }

  listEl.innerHTML=h;
  var smb=document.getElementById('bondsShowMore');
  if(smb)smb.onclick=function(){D._bondShownGroups=(D._bondShownGroups||6)+6;fillBonds(events,typeFilter);createIcons()};

  var tz=document.getElementById('evtTz');
  if(tz){var off=-new Date().getTimezoneOffset()/60;tz.textContent='Часовой пояс: Москва (UTC'+(off>=0?'+':'')+off+')';}
}

function renderCalendar(evts){
  if(!D)return;evts=evts||(D._filteredEvts||D.bond_events||[]);D._filteredEvts=evts;
  var _ct=document.getElementById('calTitle');if(_ct)_ct.textContent=MONTHS_RU[calMonth]+' '+calYear;
  var first=new Date(calYear,calMonth,1),last=new Date(calYear,calMonth+1,0);
  var startDay=(first.getDay()+6)%7;var days=last.getDate();
  var today=new Date();var todayKey=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');

  var evByDay={};evts.forEach(function(e){if(!e.date)return;var d=new Date(e.date);var k=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');if(!evByDay[k])evByDay[k]=[];evByDay[k].push(e)});

  var g='';['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].forEach(function(d){g+='<div class="cal-dow">'+d+'</div>'});
  for(var i=0;i<startDay;i++)g+='<div class="cal-day other"></div>';
  for(var d=1;d<=days;d++){
    var key=calYear+'-'+String(calMonth+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');
    var dayEvts=evByDay[key]||[];var isToday=key===todayKey;
    var cls='cal-day'+(dayEvts.length?' has-events':'')+(isToday?' today':'');
    g+='<div class="'+cls+'" data-day="'+key+'">'+d;
    if(dayEvts.length){g+='<div class="cal-dots">';dayEvts.forEach(function(e){var c=e.type==='coupon'?'var(--blue)':e.type==='dividend'?'var(--teal)':e.type==='maturity'?'var(--purple)':'var(--orange)';g+='<div class="cal-dot" style="background:'+c+'"></div>'});g+='</div>'}
    g+='</div>';
  }
  var _g_calGrid=document.getElementById('calGrid');if(_g_calGrid)_g_calGrid.innerHTML=g

  // Восстанавливаем выделение
  if(calSelectedDay){var sel=document.querySelector('.cal-day[data-day="'+calSelectedDay+'"]');if(sel)sel.classList.add('selected')}

  // Рендер popup для выбранного дня. Вынесли в общую функцию, чтобы вызывать
  // её и по клику, и при refresh — иначе popup пропадает каждые 60 сек.
  function renderCalPopup(key){
    var pp=document.getElementById('calPopup');if(!pp)return;
    var dayEvts=evByDay[key]||[];
    if(!dayEvts.length){pp.className='cal-popup';pp.innerHTML='';return;}
    var ph='<div class="cal-popup-title">'+fmtD(key)+'</div><div class="cal-popup-events">';
    dayEvts.forEach(function(e){
      var amt=e.amount||e.amount_est||0;var total=amt*(e.qty||1);
      var pCls=e.type==='coupon'?'coupon':e.type==='dividend'?'dividend':e.type==='maturity'?'maturity':'offer';
      ph+='<div class="cal-popup-event">'+
            '<div class="cal-popup-event-name"><b>'+esc(e.name)+'</b><span class="pill pill-'+pCls+'">'+(TL[e.type]||e.type)+'</span></div>'+
            (total>0?'<div class="cal-popup-event-amount up">'+eventMoney(total,e)+'</div>':'')+
          '</div>';
    });
    ph+='</div>';
    pp.innerHTML=ph;pp.className='cal-popup show';
  }

  // Если был выбран день — перерендерим popup со свежими данными (не теряем его при auto-refresh)
  if(calSelectedDay && evByDay[calSelectedDay]){
    renderCalPopup(calSelectedDay);
  } else {
    var pp0=document.getElementById('calPopup');if(pp0){pp0.className='cal-popup';pp0.innerHTML='';}
    calSelectedDay=null;
  }

  var _calGridEl=document.getElementById('calGrid');
  if(_calGridEl)_calGridEl.onclick=function(ev){
    var day=ev.target.closest('.cal-day.has-events');if(!day)return;
    var key=day.getAttribute('data-day');
    // Снимаем старое выделение, ставим новое
    document.querySelectorAll('.cal-day.selected').forEach(function(x){x.classList.remove('selected')});
    day.classList.add('selected');
    calSelectedDay=key;
    renderCalPopup(key);
  };
}

// Charts
function renderHistoryChart(){
  if(typeof Chart==='undefined')return;
  if(!D)return;var pts=D.portfolio_history||[];
  var wrap=document.getElementById('historyWrap');
  if(!wrap)return;
  if(pts.length<2){wrap.style.display='none';return}
  wrap.style.display='';
  var now=Date.now();var ranges={
    '1d':864e5,'1w':7*864e5,'1m':30*864e5,'3m':90*864e5,'all':Infinity
  };var cutoff=now-(ranges[historyRange]||30*864e5);
  var filtered=pts.filter(function(p){return new Date(p.ts).getTime()>=cutoff});
  if(filtered.length<2)filtered=pts.slice(-10);
  var labels=filtered.map(function(p){var d=new Date(p.ts);return historyRange==='1d'?d.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}):d.toLocaleDateString('ru-RU',{day:'2-digit',month:'2-digit'})});
  var values=filtered.map(function(p){return p.value});
  var isUp=values[values.length-1]>=values[0];
  var lineColor=isUp?'rgba(74,222,128,.9)':'rgba(248,113,113,.9)';
  var ctx=document.getElementById('historyChart');
  if(historyChart)historyChart.destroy();
  historyChart=new Chart(ctx,{type:'line',
    data:{labels:labels,datasets:[{data:values,borderColor:lineColor,borderWidth:2,pointRadius:0,tension:.3,fill:true,backgroundColor:function(context){var c=context.chart.ctx;var g=c.createLinearGradient(0,0,0,context.chart.height);g.addColorStop(0,isUp?'rgba(74,222,128,.22)':'rgba(248,113,113,.22)');g.addColorStop(1,'rgba(0,0,0,0)');return g}}]},
    options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{callbacks:{label:function(c){return fmt(c.parsed.y)}}}},
      scales:{x:{ticks:{color:cs().getPropertyValue('--muted').trim(),maxTicksLimit:8,font:{size:10}},grid:{display:false}},y:{ticks:{color:cs().getPropertyValue('--muted').trim(),callback:function(v){return fmt(v)}},grid:{color:'rgba(42,47,51,.5)'}}}
    }
  });
  var ch=((values[values.length-1]-values[0])/values[0]*100).toFixed(2);
  var _g_historyTitle=document.getElementById('historyTitle');if(_g_historyTitle)_g_historyTitle.innerHTML=ic('chart-line',14)+' Все счета <span class="'+(isUp?'up':'dn')+'" style="font-size:12px;margin-left:6px">'+(isUp?'+':'')+ch+'%</span>';
}

function renderAllocChart(){
  if(!D)return;var pos=D.positions_extra||[];var fPos=selAcc==='all'?pos:pos.filter(function(p){return p.account_id===selAcc});
  var labels=[],values=[],colors=[];
  if(allocMode==='types'){var t={};fPos.forEach(function(p){var l=TM[p.instrumentType]||p.instrumentType||'?';t[l]=(t[l]||0)+(p.current_value||0)});var en=Object.entries(t).filter(function(e){return e[1]>0}).sort(function(a,b){return b[1]-a[1]});labels=en.map(function(e){return e[0]});values=en.map(function(e){return e[1]})}
  else{var s=fPos.slice().filter(function(p){return(p.current_value||0)>0}).sort(function(a,b){return(b.current_value||0)-(a.current_value||0)});labels=s.map(function(p){return p.name||'?'});values=s.map(function(p){return p.current_value||0})}
  colors=values.map(function(_,i){return accentColor(i)});
  var ctx=document.getElementById('allocChart');if(allocChart)allocChart.destroy();
  allocChart=new Chart(ctx,{type:'doughnut',data:{labels:labels,datasets:[{data:values,backgroundColor:colors,borderWidth:0}]},options:{responsive:true,maintainAspectRatio:false,cutout:'55%',plugins:{legend:{position:'right',labels:{color:cs().getPropertyValue('--muted').trim(),font:{size:11},padding:6,boxWidth:10}},tooltip:{callbacks:{label:function(c){var t=c.dataset.data.reduce(function(s,v){return s+v},0);return c.label+': '+fmt(c.parsed)+' ('+(t>0?(c.parsed/t*100).toFixed(1):0)+'%)';}}}}}});
}

function renderCouponChart(){
  if(!D)return;var evts=selected(D.bond_events).filter(e=>e.type==='coupon'&&cashCode(e)==='RUB'&&dU(e.date)>=0&&dU(e.date)<=365);var months={};var totalYear=0;
  evts.forEach(function(e){if(!e.date)return;var d=new Date(e.date);var k=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
    var mon=d.toLocaleDateString('ru-RU',{month:'short'}).replace('.','');
    var full=d.toLocaleDateString('ru-RU',{month:'long',year:'numeric'});
    if(!months[k])months[k]={label:mon,full:full,sum:0};
    var a=(e.amount||e.amount_est||0)*(e.qty||1);months[k].sum+=a;totalYear+=a});
  var sorted=Object.entries(months).sort(function(a,b){return a[0].localeCompare(b[0])});
  var labels=sorted.map(function(e){return e[1].label});var vals=sorted.map(function(e){return e[1].sum});
  var fulls=sorted.map(function(e){return e[1].full});
  var mx=Math.max.apply(null,vals.concat([0]));
  var _g_couponChartTitle=document.getElementById('couponChartTitle');if(_g_couponChartTitle)_g_couponChartTitle.innerHTML=ic('coins',14)+' Купоны в ₽ за 12 мес.';
  var _g_couponTotal=document.getElementById('couponTotal');if(_g_couponTotal)_g_couponTotal.textContent=fmt(totalYear,0);

  var wrap=document.getElementById('couponChartWrap');var tbl=document.getElementById('couponTable');
  if(couponView==='table'){
    if(wrap)wrap.style.display='none';
    if(tbl){
      tbl.style.display='';
      var th='<div class="coupon-table">';
      sorted.forEach(function(e,i){
        var v=e[1].sum;var w=mx>0?Math.max(3,v/mx*100):0;var peak=(v===mx&&mx>0);
        var mLabel=e[1].label+' '+e[0].split('-')[0]; // "май 2026"
        th+='<div class="coupon-trow'+(peak?' peak':'')+'">'+
            '<span class="ct-month">'+mLabel+'</span>'+
            '<span class="ct-bar"><span style="width:'+w.toFixed(0)+'%;background:'+(peak?accentRgba(4,.85):accentRgba(i,.45))+'"></span></span>'+
            '<span class="ct-val">'+fmt(v,0)+'</span>'+
            '</div>';
      });
      th+='</div>';
      tbl.innerHTML=th;
    }
    return;
  }
  // Режим "График"
  if(tbl)tbl.style.display='none';
  if(wrap)wrap.style.display='';
  var ctx=document.getElementById('couponChart');if(couponChart)couponChart.destroy();
  couponChart=new Chart(ctx,{type:'bar',data:{labels:labels,datasets:[{data:vals,backgroundColor:vals.map(function(v,i){return v===mx&&mx>0?accentRgba(4,.85):accentRgba(i,.45)}),borderRadius:4}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{callbacks:{title:function(c){return fulls[c[0].dataIndex]||''},label:function(c){return fmt(c.parsed.y,2)}}}},scales:{x:{ticks:{color:cs().getPropertyValue('--muted').trim(),font:{size:11},maxRotation:0,minRotation:0,autoSkip:false},grid:{display:false}},y:{ticks:{color:cs().getPropertyValue('--muted').trim(),callback:function(v){return fmt(v)}},grid:{color:'rgba(42,47,51,.5)'}}}}});
}

function renderAccountChart(){
  if(!D)return;
  var ports=selected(D.portfolios).filter(function(p){return p.total>0});
  var card=document.getElementById('accountCard');
  var box=document.getElementById('accountBars');
  if(!box)return;
  if(ports.length<2){if(card)card.style.display='none';return}
  if(card)card.style.display='';
  ports=ports.slice().sort(function(a,b){return b.total-a.total});
  var mx=ports[0].total||1;
  var h='';
  ports.forEach(function(p,i){
    var w=Math.max(4,p.total/mx*100);
    h+='<div class="acct-row">'+
       '<div class="acct-top"><span class="acct-name">'+esc(p.name)+'</span><span class="acct-val">'+fmt(p.total)+'</span></div>'+
       '<div class="acct-track"><div class="acct-bar" style="width:'+w.toFixed(1)+'%;background:'+accentColor(i)+'"></div></div>'+
       '</div>';
  });
  box.innerHTML=h;
}

// Классификация позиции по валюте/металлу (для экспозиции).
// Акции/облигации РФ → RUB, наличный доллар → USD, золото → Золото, и т.д.
function _assetCurrency(p){
  var t=(p.ticker||'').toUpperCase();
  var n=(p.name||'');
  if(/GLD|GOLD|^XAU/.test(t)||/золот/i.test(n))return'Золото';
  if(/SLV|SILV|^XAG/.test(t)||/серебр/i.test(n))return'Серебро';
  if(/PLT|PLZL.*платин/i.test(t)||/платин/i.test(n))return'Платина';
  if(/^XPD|^PLDRUB/.test(t)||/паллад/i.test(n))return'Палладий';
  if(/^USD/.test(t)||/доллар/i.test(n))return'USD';
  if(/^EUR/.test(t)||/евро/i.test(n))return'EUR';
  if(/^CNY/.test(t)||/юан/i.test(n))return'CNY';
  var m=t.match(/^(GBP|CHF|JPY|HKD|TRY|KZT|BYN|AED)/);if(m)return m[1];
  return'RUB';
}
function renderCurrencyChart(){
  if(!D)return;var pos=D.positions_extra||[];var fPos=selAcc==='all'?pos:pos.filter(function(p){return p.account_id===selAcc});
  var buckets={};fPos.forEach(function(p){var cur=_assetCurrency(p);buckets[cur]=(buckets[cur]||0)+(p.current_value||0)});
  var entries=Object.entries(buckets).filter(function(e){return e[1]>0}).sort(function(a,b){return b[1]-a[1]});
  if(entries.length<1)return;
  var labels=entries.map(function(e){return e[0]});var values=entries.map(function(e){return e[1]});
  var colors=labels.map(function(_,i){return accentColor(i)});
  var ctx=document.getElementById('currencyChart');if(currencyChart)currencyChart.destroy();
  currencyChart=new Chart(ctx,{type:'doughnut',data:{labels:labels,datasets:[{data:values,backgroundColor:colors,borderWidth:0}]},options:{responsive:true,maintainAspectRatio:false,cutout:'55%',plugins:{legend:{position:'right',labels:{color:cs().getPropertyValue('--muted').trim(),font:{size:11},padding:6,boxWidth:10}},tooltip:{callbacks:{label:function(c){var t=c.dataset.data.reduce(function(s,v){return s+v},0);return c.label+': '+fmt(c.parsed)+' ('+(t>0?(c.parsed/t*100).toFixed(1):0)+'%)';}}}}}});
}

function renderAnalyticsCards(positions,ytm,tNkd){
  var el=document.getElementById('analyticsCards');if(!el)return;
  var ba=selected(D&&D.bond_analytics);
  var evts=selected(D&&D.bond_events);
  var now=Date.now();
  var bondCount=positions.filter(function(p){return p.instrumentType==='bond'}).length;
  var wSum=0,wYears=0;
  ba.forEach(function(b){if(!b.maturity_date)return;var y=(new Date(b.maturity_date)-now)/(365.25*864e5);if(y<=0)return;var w=(b.qty||0)*(b.current_price||0);wSum+=w;wYears+=y*w});
  var avgYears=wSum>0?wYears/wSum:null;
  var avgStr=avgYears==null?'—':(avgYears<1?Math.round(avgYears*12)+' мес':avgYears.toFixed(1)+' лет');
  var future=evts.filter(function(e){return (e.type==='coupon'||e.type==='dividend')&&e.date&&new Date(e.date).getTime()>=now-864e5}).sort(function(a,b){return new Date(a.date)-new Date(b.date)});
  var nextStr='—';
  if(future.length){var d=dU(future[0].date);nextStr=(d<=0?'сегодня':d===1?'завтра':'через '+d+' дн.');}
  el.innerHTML=
    '<div class="card"><div class="card-label">'+ic('landmark',14)+' Облигаций</div><div class="card-value">'+bondCount+'</div></div>'+
    '<div class="card"><div class="card-label">'+ic('hourglass',14)+' Средний срок</div><div class="card-value">'+avgStr+'</div></div>'+
    '<div class="card"><div class="card-label">'+ic('calendar-clock',14)+' Ближайшая выплата</div><div class="card-value">'+nextStr+'</div></div>';
}

function _ladderPlural(n){var a=Math.abs(n)%100,b=a%10;if(a>10&&a<20)return'бумаг';if(b>1&&b<5)return'бумаги';if(b===1)return'бумага';return'бумаг';}

function renderBondLadder(){
  if(!D)return;
  var ba=selected(D.bond_analytics);
  var evts=selected(D.bond_events);
  var wrap=document.getElementById('ladderWrap');
  var bonds=ba.filter(function(b){return b.maturity_date});
  if(!bonds.length){if(wrap)wrap.style.display='none';return}

  // Оферты по бумаге (ближайшая будущая)
  var offers={};
  evts.forEach(function(e){
    if(e.type==='offer'||e.type==='call'){var k=e.figi||e.isin;(offers[k]=offers[k]||[]).push(new Date(e.date));}
  });

  var now=Date.now();
  bonds=bonds.map(function(b){
    var mat=new Date(b.maturity_date);
    var years=Math.max(0,(mat-now)/(365.25*864e5));
    var val=(b.qty||0)*(b.current_price||0);
    var offs=(offers[b.figi]||offers[b.isin]||[]).filter(function(d){var oy=(d-now)/(365.25*864e5);return oy>0&&oy<years}).sort(function(a,b){return a-b});
    return {name:b.name,isin:b.isin,figi:b.figi,ticker:b.ticker||'',qty:b.qty,maturity:mat,years:years,value:val,nextOffer:offs.length?offs[0]:null};
  }).filter(function(b){return b.years>0}).sort(function(a,b){return a.maturity-b.maturity});

  if(!bonds.length){if(wrap)wrap.style.display='none';return}
  if(wrap)wrap.style.display='';

  var body=document.getElementById('ladderBody');
  var legend=document.getElementById('ladderLegend');
  if(ladderMode==='table'){
    if(body)body.innerHTML=renderLadderTable(bonds);
    if(legend)legend.innerHTML='';
  }else{
    if(body)body.innerHTML=renderLadderBuckets(bonds);
    if(legend)legend.innerHTML='';
  }
  // Активный чип
  document.querySelectorAll('#ladderModeChips .chip').forEach(function(c){
    c.classList.toggle('active',c.getAttribute('data-lmode')===ladderMode);
  });
}

// Общий разбор бумаг по бакетам сроков (используется обоими режимами).
function _ladderBuckets(bonds){
  var defs=[
    {label:'до 1 года',max:1},
    {label:'1–2 года', max:2},
    {label:'2–3 года', max:3},
    {label:'3–5 лет',  max:5},
    {label:'5+ лет',   max:Infinity}
  ];
  defs.forEach(function(d,i){d.color=accentColor(i);d.bonds=[];});
  bonds.forEach(function(b){for(var i=0;i<defs.length;i++){if(b.years<=defs[i].max){defs[i].bonds.push(b);break;}}});
  return defs;
}

// Переключение раскрытия бакета (раскрывает список бумаг под полосой).
window.toggleLadderBucket=function(label,headEl){
  ladderOpen[label]=!ladderOpen[label];
  var g=headEl.closest('.lb-group');if(g)g.classList.toggle('open',ladderOpen[label]);
};

// Режим "Визуально": распределение по срокам + раскрывающийся список бумаг.
function renderLadderBuckets(bonds){
  var buckets=_ladderBuckets(bonds);
  var maxVal=1;
  buckets.forEach(function(bk){var v=bk.bonds.reduce(function(s,b){return s+b.value},0);if(v>maxVal)maxVal=v;});
  var h='<div class="ladder-buckets">';
  buckets.forEach(function(bk){
    if(!bk.bonds.length)return;
    var val=bk.bonds.reduce(function(s,b){return s+b.value},0);
    var pct=Math.max(4,val/maxVal*100);
    var nOffers=bk.bonds.filter(function(b){return b.nextOffer}).length;
    var open=!!ladderOpen[bk.label];
    h+='<div class="lb-group'+(open?' open':'')+'">';
    h+='<div class="lb-row" onclick="toggleLadderBucket(\''+bk.label+'\',this)">'+
       '<div class="lb-label"><i data-lucide="chevron-right" class="lb-chev"></i>'+bk.label+'</div>'+
       '<div class="lb-track"><div class="lb-bar" style="width:'+pct.toFixed(1)+'%;background:'+bk.color+'"></div></div>'+
       '<div class="lb-meta"><b>'+bk.bonds.length+'</b> '+_ladderPlural(bk.bonds.length)+
         (nOffers?'<span class="lb-offer" title="С офертой">'+ic('alert-triangle',11)+nOffers+'</span>':'')+
       '</div>'+
       '</div>';
    h+='<div class="lb-items">';
    bk.bonds.forEach(function(b){
      var ticker=b.ticker||b.isin||'';
      var matStr=b.maturity.toLocaleDateString('ru-RU',{day:'2-digit',month:'short',year:'numeric'});
      var yStr=b.years<1?Math.round(b.years*12)+' мес':b.years.toFixed(1)+' г';
      var offerBadge='';
      if(b.nextOffer){
        var od=b.nextOffer.toLocaleDateString('ru-RU',{day:'2-digit',month:'short',year:'2-digit'});
        offerBadge=' <span class="lb-offer-badge" title="Дата оферты">'+ic('alert-triangle',9)+' оферта '+od+'</span>';
      }
      h+='<div class="lb-item" onclick="openInstr(\''+esc(ticker)+'\',\'bond\',\''+esc(b.figi)+'\')">'+
         '<span class="lb-item-name">'+esc(b.name)+offerBadge+'</span>'+
         '<span class="lb-item-meta">'+esc(ticker)+' · '+matStr+' · '+yStr+'</span>'+
         '</div>';
    });
    h+='</div></div>';
  });
  h+='</div>';
  return h;
}

// Режим "В цифрах": таблица, сгруппированная по срокам.
function renderLadderTable(bonds){
  var buckets=_ladderBuckets(bonds);
  var h='<div class="ladder-table">';
  h+='<div class="lt-head"><span>Облигация</span><span class="num">Погашение</span><span class="num">Срок</span><span class="num col-qty">Кол-во</span></div>';
  buckets.forEach(function(bk){
    if(!bk.bonds.length)return;
    h+='<div class="lt-group-head" style="color:'+bk.color+'">'+bk.label+' · '+bk.bonds.length+' '+_ladderPlural(bk.bonds.length)+'</div>';
    bk.bonds.forEach(function(b){
      var ticker=b.ticker||b.isin||'';
      var matStr=b.maturity.toLocaleDateString('ru-RU',{day:'2-digit',month:'short',year:'numeric'});
      var soon=b.years<1;
      var yStr=soon?Math.round(b.years*12)+' мес':b.years.toFixed(1)+' г';
      var offerBadge=b.nextOffer?' <span class="pill pill-offer" style="font-size:9px;padding:1px 6px">оферта</span>':'';
      h+='<div class="lt-row" onclick="openInstr(\''+esc(ticker)+'\',\'bond\',\''+esc(b.figi)+'\')">'+
         '<div class="lt-name"><div class="lt-name-t">'+esc(b.name)+offerBadge+'</div><div class="lt-sub">'+esc(ticker)+'</div></div>'+
         '<div class="num">'+matStr+'</div>'+
         '<div class="num'+(soon?' term-soon':'')+'">'+yStr+'</div>'+
         '<div class="num col-qty">'+fmtQty(b.qty)+' шт.</div>'+
         '</div>';
    });
  });
  h+='</div>';
  return h;
}

function renderMovers(positions){
  var wd=positions.filter(function(p){return p.day_delta!=null&&p.day_delta!==0}).sort(function(a,b){return b.day_delta-a.day_delta});
  var g=wd.filter(function(p){return p.day_delta>0}).slice(0,5);
  var l=wd.filter(function(p){return p.day_delta<0}).slice(-5).reverse();
  function row(p,cls){
    var pct=p.current_value>0?(p.day_delta/p.current_value*100):0;
    var sign=p.day_delta>0?'+':'';
    return '<div class="mover-row" onclick="openInstr(\''+esc(p.ticker||p.isin)+'\',\''+p.instrumentType+'\',\''+esc(p.figi||'')+'\')">'+
      '<span class="mover-name">'+esc(p.name)+'</span>'+
      '<span class="mover-vals '+cls+'"><span class="v">'+sign+fmt(p.day_delta)+'</span><span class="p">'+sign+pct.toFixed(2)+'%</span></span>'+
      '</div>';
  }
  var h='<div class="movers-grid"><div>'+
    '<div class="movers-col-title up">'+ic('trending-up',13)+' \u041b\u0443\u0447\u0448\u0438\u0435</div>';
  h+= g.length?g.map(function(p){return row(p,'up')}).join(''):'<div class="empty" style="padding:14px 0;color:var(--muted);font-size:13px">\u041d\u0435\u0442 \u0440\u043e\u0441\u0442\u0430</div>';
  h+='</div><div>'+
    '<div class="movers-col-title dn">'+ic('trending-down',13)+' \u0425\u0443\u0434\u0448\u0438\u0435</div>';
  h+= l.length?l.map(function(p){return row(p,'dn')}).join(''):'<div class="empty" style="padding:14px 0;color:var(--muted);font-size:13px">\u041d\u0435\u0442 \u043f\u0430\u0434\u0435\u043d\u0438\u0439</div>';
  h+='</div></div>';
  var _g_moversBlock=document.getElementById('moversBlock');if(_g_moversBlock)_g_moversBlock.innerHTML=h;
}


function loadData(){return Promise.resolve().then(function(){return pywebview.api.get_data()}).then(function(raw){
  render(JSON.parse(raw));
  document.getElementById('dataStatus').style.display='none';
}).catch(function(err){
  console.error('render/loadData error:',err);
  var status=document.getElementById('dataStatus');
  status.textContent='Не удалось обновить экран. Повторим автоматически; можно нажать «Обновить». Подробности в журнале.';
  status.style.display='block';
})}
var _dataLoaded=false;
function startLoading(){
  if(_dataLoaded)return;
  _dataLoaded=true;
  loadConnectionsMap();   // подгружаем мапу connection_name → broker для иконок банков
  loadData();
  setInterval(loadData,30000);
}
window.addEventListener('pywebviewready',startLoading);
// Fallback: если pywebviewready не сработал за 2 сек — пробуем загрузить
document.addEventListener('DOMContentLoaded',function(){
  if(typeof lucide!=='undefined')createIcons();
  setTimeout(function(){if(!_dataLoaded)startLoading()},2000);
});

// Sort (inline onchange calls this)
window._doSort=function(v){
  posSortBy=v;
  if(D&&D._lastPosArgs)applyPosFilter(D._lastPosArgs[0],D._lastPosArgs[1],D._lastPosArgs[2]);
  createIcons();
};
// Search
document.getElementById('posSearch').addEventListener('input',function(){
  posSearchQuery=this.value.toLowerCase();
  if(D&&D._lastPosArgs)applyPosFilter(D._lastPosArgs[0],D._lastPosArgs[1],D._lastPosArgs[2]);
  createIcons();
});
// Фильтр по количеству (от/до) — popover в панели управления Позиций
(function(){
  var fw=document.getElementById('qtyFilter');if(!fw)return;
  var btn=document.getElementById('qtyFilterBtn');
  var minI=document.getElementById('qtyMin');
  var maxI=document.getElementById('qtyMax');
  var lbl=document.getElementById('qtyFilterLabel');
  var reset=document.getElementById('qtyReset');
  function apply(){
    var mn=minI.value.trim()===''?null:Math.max(0,parseFloat(minI.value));
    var mx=maxI.value.trim()===''?null:Math.max(0,parseFloat(maxI.value));
    posQtyMin=(mn==null||isNaN(mn))?null:mn;
    posQtyMax=(mx==null||isNaN(mx))?null:mx;
    var active=posQtyMin!=null||posQtyMax!=null;
    fw.classList.toggle('active',active);
    if(lbl)lbl.textContent=active?((posQtyMin!=null?posQtyMin:'')+'–'+(posQtyMax!=null?posQtyMax:'')):'Кол-во';
    if(D&&D._lastPosArgs)applyPosFilter(D._lastPosArgs[0],D._lastPosArgs[1],D._lastPosArgs[2]);
    createIcons();
  }
  btn.addEventListener('click',function(e){e.stopPropagation();fw.classList.toggle('open')});
  minI.addEventListener('input',apply);
  maxI.addEventListener('input',apply);
  reset.addEventListener('click',function(){minI.value='';maxI.value='';apply();fw.classList.remove('open')});
  document.addEventListener('click',function(e){if(!fw.contains(e.target))fw.classList.remove('open')});
})();
// Упрощённый дизайн: чипы сортировки + фильтр количества для списка позиций.
(function(){
  var sc=document.getElementById('simpleSortChips');
  if(sc)sc.addEventListener('click',function(e){
    var c=e.target.closest('.chip');if(!c)return;
    var f=c.getAttribute('data-ssort');
    if(posSortBy===f){posSortDir=(posSortDir==='desc')?'asc':'desc';}
    else{posSortBy=f;posSortDir=(f==='name')?'asc':'desc';}
    sc.querySelectorAll('.chip').forEach(function(x){x.classList.toggle('active',x.getAttribute('data-ssort')===posSortBy)});
    if(D)render(D);
  });
  var fw=document.getElementById('qtyFilter2');
  if(fw){
    var btn=document.getElementById('qtyFilterBtn2');
    var minI=document.getElementById('qtyMin2');
    var maxI=document.getElementById('qtyMax2');
    var lbl=document.getElementById('qtyFilterLabel2');
    var reset=document.getElementById('qtyReset2');
    function apply(){
      var mn=minI.value.trim()===''?null:Math.max(0,parseFloat(minI.value));
      var mx=maxI.value.trim()===''?null:Math.max(0,parseFloat(maxI.value));
      posQtyMin=(mn==null||isNaN(mn))?null:mn;
      posQtyMax=(mx==null||isNaN(mx))?null:mx;
      var active=posQtyMin!=null||posQtyMax!=null;
      fw.classList.toggle('active',active);
      if(lbl)lbl.textContent=active?((posQtyMin!=null?posQtyMin:'')+'–'+(posQtyMax!=null?posQtyMax:'')):'Кол-во';
      if(D)render(D);
    }
    btn.addEventListener('click',function(e){e.stopPropagation();fw.classList.toggle('open')});
    minI.addEventListener('input',apply);
    maxI.addEventListener('input',apply);
    reset.addEventListener('click',function(){minI.value='';maxI.value='';apply();fw.classList.remove('open')});
    document.addEventListener('click',function(e){if(!fw.contains(e.target))fw.classList.remove('open')});
  }
})();
// Сортировка кликом по заголовку колонки (Стоимость / Доля / P&L).
// Клик по той же колонке — переключает направление (по убыв. ↓ ↔ по возр. ↑).
(function(){
  var head=document.querySelector('.pos-table-head');
  if(!head)return;
  head.addEventListener('click',function(e){
    var col=e.target.closest('.sort-col');if(!col)return;
    var field=col.getAttribute('data-sort');
    if(posSortBy===field){
      posSortDir=(posSortDir==='desc')?'asc':'desc'; // та же колонка → меняем направление
    }else{
      posSortBy=field;posSortDir='desc'; // новая колонка → по убыванию
    }
    var ss=document.getElementById('posSort');if(ss)ss.value=posSortBy; // синхроним дропдаун
    if(D&&D._lastPosArgs)applyPosFilter(D._lastPosArgs[0],D._lastPosArgs[1],D._lastPosArgs[2]);
    createIcons();
  });
})();
// Export
document.getElementById('selExport').addEventListener('change',function(){
  // После клика сбрасываем .value в пустой — лейбл вернётся в placeholder ("Экспорт").
  var v=this.value;this.value='';
  if(!D)return;
  if(v==='excel'){
    pywebview.api.export_xlsx().then(function(r){
      if(r&&r!=='no_data')alert('Сохранено: '+r);
    }).catch(function(e){alert('Ошибка: '+e)});
  }else if(v==='xml'){
    pywebview.api.export_excel().then(function(r){
      if(r&&r!=='no_data')alert('Сохранено: '+r);
    }).catch(function(e){alert('Ошибка: '+e)});
  }
});

// ── Hotkeys ──
document.addEventListener('keydown',function(e){
  if(e.target.tagName==='INPUT'||e.target.tagName==='SELECT'||e.target.tagName==='TEXTAREA')return;
  if((e.ctrlKey||e.metaKey)&&e.key==='r'){e.preventDefault();try{pywebview.api.refresh()}catch(ex){}}
  if(e.key==='Escape'){try{window.close()}catch(ex){}}
  if(e.key==='1'){activeTab='overview';setActiveTab(activeTab);document.querySelectorAll('#mainTabs .tab').forEach(function(x){x.classList.toggle('active',x.getAttribute('data-tab')==='overview')})}
  if(e.key==='2'){activeTab='positions';setActiveTab(activeTab);document.querySelectorAll('#mainTabs .tab').forEach(function(x){x.classList.toggle('active',x.getAttribute('data-tab')==='positions')})}
  if(e.key==='3'){activeTab='bonds';setActiveTab(activeTab);document.querySelectorAll('#mainTabs .tab').forEach(function(x){x.classList.toggle('active',x.getAttribute('data-tab')==='bonds')})}
  if(e.key==='4'){activeTab='analytics';setActiveTab(activeTab);document.querySelectorAll('#mainTabs .tab').forEach(function(x){x.classList.toggle('active',x.getAttribute('data-tab')==='analytics')})}
});

// ── Relative time ──
var _lastUpdateTs=null;
var _origUpdateTitle=null;
function updateRelativeTime(){
  if(!_lastUpdateTs)return;
  var diff=Math.floor((Date.now()-_lastUpdateTs)/1000);
  var el=document.getElementById('lastUpdate');if(!el)return;
  var txt;
  if(diff<5)txt='только что';
  else if(diff<60)txt=diff+' сек назад';
  else if(diff<3600)txt=Math.floor(diff/60)+' мин назад';
  else txt=_origUpdateTitle||'';
  el.textContent=txt;
}
setInterval(updateRelativeTime,5000);
