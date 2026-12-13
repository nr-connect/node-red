(function(l,r){typeof exports=="object"&&typeof module<"u"?r(exports,require("vue")):typeof define=="function"&&define.amd?define(["exports","vue"],r):(l=typeof globalThis<"u"?globalThis:l||self,r(l["ui-nr-connect-profile"]={},l.Vue))})(this,(function(l,r){"use strict";const _={account:{unavailable:"Profile unavailable",localAccess:"Local access",loadError:"Could not load account details",directConnection:"Direct connection",triggerAria:"Account: {name}",buttons:{signOut:"Sign out"}},roles:{admin:"Admin",operator:"Operator",viewer:"Viewer"},push:{defaultLabel:"Push Notifications",pills:{na:"N/A",blocked:"Blocked",on:"On",off:"Off"},statusOff:"Off — toggle to enable push alerts",statusBlocked:"Notifications blocked in browser settings — allow in site settings",statusSubscribed:"Subscribed for push alerts",statusUnsubscribed:"Unsubscribed from push alerts",statusHttpsRequired:"Push notifications require HTTPS",statusUnsupported:"Push notifications are not supported in this browser",statusRequesting:"Requesting notification permission...",statusUpdating:"Updating push subscription...",statusDismissed:"Permission prompt dismissed",statusConfigLoadFailed:"Unable to load push configuration",statusNotConfigured:"Push notifications are not configured on the portal",statusRegisterFailed:"Could not register this browser for push notifications",statusUpdateFailed:"Failed to update push subscription",statusInitFailed:"Push initialization failed",statusSetupTimedOut:"Push notification setup timed out",statusSetupFailed:"Push notification setup failed",serverReturnedHttp:"Server returned HTTP {status}"}},U={account:{unavailable:"Profil nicht verfügbar",localAccess:"Lokaler Zugriff",loadError:"Kontodetails konnten nicht geladen werden",directConnection:"Direkte Verbindung",triggerAria:"Konto: {name}",buttons:{signOut:"Abmelden"}},roles:{admin:"Admin",operator:"Operator",viewer:"Betrachter"},push:{defaultLabel:"Push-Mitteilungen",pills:{na:"N/V",blocked:"Blockiert",on:"Ein",off:"Aus"},statusOff:"Aus — zum Aktivieren umschalten",statusBlocked:"In den Browsereinstellungen blockiert — für diese Seite erlauben",statusSubscribed:"Für Push-Mitteilungen angemeldet",statusUnsubscribed:"Von Push-Mitteilungen abgemeldet",statusHttpsRequired:"Push-Mitteilungen erfordern HTTPS",statusUnsupported:"Push-Mitteilungen werden in diesem Browser nicht unterstützt",statusRequesting:"Berechtigung wird angefordert...",statusUpdating:"Push-Abo wird aktualisiert...",statusDismissed:"Berechtigungsabfrage geschlossen",statusConfigLoadFailed:"Push-Konfiguration konnte nicht geladen werden",statusNotConfigured:"Push-Mitteilungen sind im Portal nicht konfiguriert",statusRegisterFailed:"Browser konnte nicht für Push registriert werden",statusUpdateFailed:"Push-Abo konnte nicht aktualisiert werden",statusInitFailed:"Push-Initialisierung fehlgeschlagen",statusSetupTimedOut:"Zeitüberschreitung bei der Push-Einrichtung",statusSetupFailed:"Push-Einrichtung fehlgeschlagen",serverReturnedHttp:"Serverantwort: HTTP {status}"}},T={account:{unavailable:"Profil indisponible",localAccess:"Accès local",loadError:"Impossible de charger les détails du compte",directConnection:"Connexion directe",triggerAria:"Compte : {name}",buttons:{signOut:"Se déconnecter"}},roles:{admin:"Admin",operator:"Opérateur",viewer:"Lecteur"},push:{defaultLabel:"Notifications push",pills:{na:"N/D",blocked:"Bloqué",on:"Activé",off:"Désactivé"},statusOff:"Désactivé — activer pour recevoir les alertes",statusBlocked:"Notifications bloquées dans le navigateur — autorisez ce site",statusSubscribed:"Abonné aux notifications push",statusUnsubscribed:"Désabonné des notifications push",statusHttpsRequired:"Les notifications push nécessitent HTTPS",statusUnsupported:"Notifications push non prises en charge par ce navigateur",statusRequesting:"Demande d'autorisation en cours...",statusUpdating:"Mise à jour de l'abonnement push...",statusDismissed:"Demande d'autorisation ignorée",statusConfigLoadFailed:"Impossible de charger la configuration push",statusNotConfigured:"Les notifications push ne sont pas configurées sur le portail",statusRegisterFailed:"Impossible d'enregistrer ce navigateur pour le push",statusUpdateFailed:"Échec de la mise à jour de l'abonnement push",statusInitFailed:"Échec de l'initialisation push",statusSetupTimedOut:"Délai d'attente dépassé lors de la configuration push",statusSetupFailed:"Échec de la configuration push",serverReturnedHttp:"Le serveur a renvoyé HTTP {status}"}},E={account:{unavailable:"Profilo non disponibile",localAccess:"Accesso locale",loadError:"Impossibile caricare i dettagli dell'account",directConnection:"Connessione diretta",triggerAria:"Account: {name}",buttons:{signOut:"Disconnetti"}},roles:{admin:"Admin",operator:"Operatore",viewer:"Visitatore"},push:{defaultLabel:"Notifiche push",pills:{na:"N/D",blocked:"Bloccate",on:"Attive",off:"Disattive"},statusOff:"Disattive — attiva per ricevere gli avvisi push",statusBlocked:"Notifiche bloccate nel browser — consenti nelle impostazioni del sito",statusSubscribed:"Iscritto agli avvisi push",statusUnsubscribed:"Disiscritto dagli avvisi push",statusHttpsRequired:"Le notifiche push richiedono HTTPS",statusUnsupported:"Notifiche push non supportate in questo browser",statusRequesting:"Richiesta autorizzazione notifiche...",statusUpdating:"Aggiornamento iscrizione push...",statusDismissed:"Richiesta di autorizzazione chiusa",statusConfigLoadFailed:"Impossibile caricare la configurazione push",statusNotConfigured:"Le notifiche push non sono configurate sul portale",statusRegisterFailed:"Impossibile registrare questo browser per le notifiche push",statusUpdateFailed:"Aggiornamento iscrizione push non riuscito",statusInitFailed:"Inizializzazione push non riuscita",statusSetupTimedOut:"Configurazione notifiche push scaduta",statusSetupFailed:"Configurazione notifiche push non riuscita",serverReturnedHttp:"Il server ha restituito HTTP {status}"}},R={account:{unavailable:"Profiel niet beschikbaar",localAccess:"Lokale toegang",loadError:"Kan accountgegevens niet laden",directConnection:"Directe verbinding",triggerAria:"Account: {name}",buttons:{signOut:"Uitloggen"}},roles:{admin:"Admin",operator:"Operator",viewer:"Kijker"},push:{defaultLabel:"Pushmeldingen",pills:{na:"N.v.t.",blocked:"Geblokkeerd",on:"Aan",off:"Uit"},statusOff:"Uit — schakel in voor pushmeldingen",statusBlocked:"Meldingen geblokkeerd in browser — sta toe in site-instellingen",statusSubscribed:"Geabonneerd op pushmeldingen",statusUnsubscribed:"Afgemeld voor pushmeldingen",statusHttpsRequired:"Pushmeldingen vereisen HTTPS",statusUnsupported:"Pushmeldingen worden niet ondersteund in deze browser",statusRequesting:"Toestemming voor meldingen vragen...",statusUpdating:"Push-abonnement bijwerken...",statusDismissed:"Toestemmingsvenster gesloten",statusConfigLoadFailed:"Kan pushconfiguratie niet laden",statusNotConfigured:"Pushmeldingen zijn niet geconfigureerd op het portaal",statusRegisterFailed:"Kan deze browser niet registreren voor pushmeldingen",statusUpdateFailed:"Bijwerken van push-abonnement mislukt",statusInitFailed:"Push-initialisatie mislukt",statusSetupTimedOut:"Time-out bij instellen van pushmeldingen",statusSetupFailed:"Instellen van pushmeldingen mislukt",serverReturnedHttp:"Server gaf HTTP {status} terug"}},L=["en","de","fr","it","nl"],p="en",x="__nr_connect_locale",f={en:_,de:U,fr:T,it:E,nl:R},y=new Set(L);function g(e){if(typeof e!="string")return null;const t=e.trim().toLowerCase().replace(/_/g,"-");if(!t)return null;if(y.has(t))return t;const s=t.split("-")[0];return s&&y.has(s)?s:null}function A(){if(typeof document>"u"||typeof document.cookie!="string")return null;const e=x.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),t=new RegExp(`(?:^|;\\s*)${e}=([^;]*)`).exec(document.cookie);if(!t)return null;try{return g(decodeURIComponent(t[1]))}catch{return null}}function N(e){const t=g(e);if(t)return t;const s=A();if(s)return s;if(typeof navigator<"u"){const i=Array.isArray(navigator.languages)&&navigator.languages.length>0?navigator.languages:navigator.language?[navigator.language]:[];for(const n of i){const o=g(n);if(o)return o}}return p}function v(e,t){const s=t.split(".");let i=e;for(const n of s){if(!i||typeof i!="object"||!(n in i))return;i=i[n]}return i}function $(e){const t=f[e]||f[p];return(s,i)=>{const n=v(t,s)??v(f[p],s);return typeof n!="string"?s:i?n.replace(/\{([a-zA-Z0-9_]+)\}/g,(o,a)=>Object.prototype.hasOwnProperty.call(i,a)?String(i[a]):o):n}}const S="ui-nr-connect-profile-styles",P="13.3.0",k="nr-connect-push",B=60*1e3,F=720*60*1e3,M=1500,I=4e3,D=15*1e3,c=new Map,h=new Map;let d=null,m=0,b=!1;function z(){c.clear(),h.clear(),d=null,m=0,b=!1}function K(){if(typeof document>"u"||document.getElementById(S))return;const e=document.createElement("style");e.id=S,e.textContent=`
.nrc-profile {
  display: flex;
  flex-direction: column;
  min-width: 0;
  width: 100%;
}
.nrc-profile--group {
  gap: 10px;
  padding: 2px 0;
}
.nrc-profile--menu {
  gap: 0;
}
.nrc-profile-menu-card {
  overflow: hidden;
  border: 1px solid rgba(var(--v-border-color, 128, 128, 128), var(--v-border-opacity, 0.14));
}
.nrc-profile-header {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  width: 100%;
}
.nrc-profile--menu .nrc-profile-header {
  padding: 14px 14px 12px;
}
.nrc-profile-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 auto;
}
.nrc-profile-name-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.nrc-profile-name {
  font-weight: 600;
  font-size: 0.92rem;
  line-height: 1.25;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.nrc-profile-email {
  opacity: 0.7;
  font-size: 0.8rem;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.nrc-profile-local {
  opacity: 0.68;
  font-size: 0.78rem;
  line-height: 1.3;
}
.nrc-profile-role {
  flex: 0 0 auto;
  font-weight: 600;
  letter-spacing: 0.01em;
}
.nrc-profile-divider {
  height: 1px;
  width: 100%;
  background: rgba(var(--v-border-color, 128, 128, 128), var(--v-border-opacity, 0.12));
}
.nrc-profile-actions {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.nrc-profile--menu .nrc-profile-actions {
  padding: 6px;
}
.nrc-profile-push-btn {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid rgba(var(--v-border-color, 128, 128, 128), var(--v-border-opacity, 0.12));
  border-radius: 10px;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease, opacity 140ms ease;
  font: inherit;
}
.nrc-profile--menu .nrc-profile-push-btn {
  border-color: transparent;
  border-radius: 8px;
}
.nrc-profile-push-btn:hover:not(:disabled) {
  background: rgba(var(--v-theme-on-surface, 128, 128, 128), 0.06);
}
.nrc-profile-push-btn:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary, 25, 118, 210));
  outline-offset: -2px;
}
.nrc-profile-push-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.nrc-profile-bell-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 999px;
  flex: 0 0 32px;
  background: rgba(var(--v-theme-on-surface, 128, 128, 128), 0.08);
  color: inherit;
  transition: background-color 140ms ease, color 140ms ease;
}
.nrc-profile-push-btn--on .nrc-profile-bell-badge {
  background: rgba(var(--v-theme-primary, 25, 118, 210), 0.14);
  color: rgb(var(--v-theme-primary, 25, 118, 210));
}
.nrc-profile-push-btn--blocked .nrc-profile-bell-badge {
  background: rgba(var(--v-theme-error, 176, 0, 32), 0.12);
  color: rgb(var(--v-theme-error, 176, 0, 32));
}
.nrc-profile-push-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  flex: 1 1 auto;
}
.nrc-profile-push-label {
  font-size: 0.85rem;
  font-weight: 500;
  line-height: 1.25;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.nrc-profile-push-status {
  font-size: 0.74rem;
  line-height: 1.25;
  opacity: 0.68;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.nrc-profile-push-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 34px;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  flex: 0 0 auto;
  background: rgba(var(--v-theme-on-surface, 128, 128, 128), 0.09);
  color: inherit;
  opacity: 0.82;
}
.nrc-profile-push-btn--on .nrc-profile-push-pill {
  background: rgba(var(--v-theme-primary, 25, 118, 210), 0.15);
  color: rgb(var(--v-theme-primary, 25, 118, 210));
  opacity: 1;
}
.nrc-profile-push-btn--blocked .nrc-profile-push-pill {
  background: rgba(var(--v-theme-error, 176, 0, 32), 0.12);
  color: rgb(var(--v-theme-error, 176, 0, 32));
  opacity: 1;
}
.nrc-profile-spinner {
  width: 12px;
  height: 12px;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 999px;
  animation: nrc-spin 650ms linear infinite;
}
@keyframes nrc-spin {
  to { transform: rotate(360deg); }
}
.nrc-profile-signout-row {
  padding: 6px;
}
.nrc-profile-signout {
  justify-content: flex-start;
  text-transform: none;
  letter-spacing: 0;
  font-weight: 500;
}
.nrc-profile--group .nrc-profile-signout {
  align-self: flex-start;
}
.nrc-profile-initials {
  font-weight: 600;
  font-size: 0.85rem;
  color: rgb(var(--v-theme-on-primary, 255, 255, 255));
}
.nrc-profile-trigger {
  position: relative;
}
`,document.head.appendChild(e)}function j(e,t){const s=typeof e=="string"?e.trim():"";if(s){const n=s.split(/\s+/).filter(Boolean);if(n.length===1)return n[0].charAt(0).toUpperCase();if(n.length>1)return(n[0].charAt(0)+n[n.length-1].charAt(0)).toUpperCase()}const i=typeof t=="string"?t.trim():"";return i?i.charAt(0).toUpperCase():""}function q(){if(typeof Notification>"u"||typeof Notification.requestPermission!="function")return Promise.resolve("denied");try{let e=!1,t;const s=new Promise(n=>{t=o=>{e||(e=!0,n(o||Notification.permission||"default"))}}),i=Notification.requestPermission(n=>{t(n)});return i&&typeof i.then=="function"&&i.then(n=>t(n),()=>t(Notification.permission==="granted"?"granted":"denied")),s}catch{return Promise.resolve("denied")}}function w(e){return`nrc_push_sync_v1:${typeof window<"u"?window.location.origin:""}${e}`}function H(e){try{if(typeof localStorage>"u")return null;const t=localStorage.getItem(w(e));if(!t)return null;const s=JSON.parse(t);if(s&&typeof s.token=="string"&&typeof s.syncedAt=="number")return s}catch{}return null}function C(e,t,s){try{if(typeof localStorage>"u")return;localStorage.setItem(w(e),JSON.stringify({token:t,email:s||"",syncedAt:Date.now()}))}catch{}}function O(e){try{if(typeof localStorage>"u")return;localStorage.removeItem(w(e))}catch{}}const W={name:"UINrConnectProfile",inject:{$socket:{default:null}},props:{id:{type:String,required:!0},props:{type:Object,default:()=>({})},state:{type:Object,default:()=>({enabled:!0,visible:!0})}},data(){return{loading:!0,user:null,local:!0,signOutBaseUrl:null,imgFailed:!1,basePath:"/dashboard",teleportReady:!1,loadError:!1,isUnmounted:!1,pushConfig:null,pushConfigLoaded:!1,pushConfigured:null,pushSupported:!0,pushState:!1,pushEnabled:!1,pushLoading:!1,pushStatusKey:null,pushStatusRaw:"",currentToken:null,signingOut:!1}},computed:{locale(){return N(this.props?.locale)},pushStatus(){return this.pushStatusKey?this.tw(this.pushStatusKey):this.pushStatusRaw||""},displayName(){return this.loadError?this.tw("account.unavailable"):this.user?.name||this.user?.email||this.tw("account.localAccess")},initials(){return j(this.user?.name,this.user?.email)},showPhoto(){return!!this.user?.photoUrl&&!this.imgFailed},signOutHref(){if(this.local||!this.signOutBaseUrl||this.props.showSignOut===!1)return null;const e=typeof window<"u"?window.location.origin:"";return`${this.signOutBaseUrl}?redirect=${encodeURIComponent(e+this.basePath)}`},signOutSessionUrl(){if(!this.signOutBaseUrl)return null;try{return new URL("/api/auth/session",this.signOutBaseUrl).href}catch{return null}},edgeRefreshUrl(){if(!this.signOutBaseUrl)return null;try{return new URL("/api/auth/edge-refresh",this.signOutBaseUrl).href}catch{return null}},roleLabel(){const e=this.user?.role;if(typeof e!="string"||!e)return"";const t=e.trim().toLowerCase();return t==="admin"||t==="operator"||t==="viewer"?this.tw(`roles.${t}`):e.charAt(0).toUpperCase()+e.slice(1)},pushFeatureEnabled(){return this.props.showPushToggle!==!1&&!this.loading&&!!this.user?.email},showPushSection(){return this.pushFeatureEnabled?this.pushSupported?this.pushConfigured===!0:!0:!1},pushLabel(){const e=typeof this.props.pushLabel=="string"?this.props.pushLabel.trim():"";return!e||e==="Push Notifications"?this.tw("push.defaultLabel"):this.props.pushLabel},displayedPushStatus(){return this.props.showPushStatus!==!1?this.pushStatus:""},pushBlocked(){return!this.pushSupported||typeof Notification<"u"&&Notification.permission==="denied"?!0:this.pushStatusKey==="push.statusBlocked"},pushBellIcon(){return this.pushBlocked?"mdi-bell-off-outline":this.pushState?"mdi-bell-ring":"mdi-bell-outline"},pushPillText(){return this.pushSupported?this.pushBlocked?this.tw("push.pills.blocked"):this.pushState?this.tw("push.pills.on"):this.tw("push.pills.off"):this.tw("push.pills.na")}},async mounted(){if(K(),this.basePath=this.resolveBasePath(),this.props.placement==="appbar"){if(await r.nextTick(),this.isUnmounted)return;this.checkOrObserveAppBar()}await this.loadProfile(),!this.isUnmounted&&(!this.local&&this.edgeRefreshUrl&&this.attachSessionRecoveryListeners(),this.pushFeatureEnabled&&await this.initializePush())},unmounted(){this.isUnmounted=!0,this.detachSessionRecoveryListeners(),this._teleportTimer&&(clearTimeout(this._teleportTimer),this._teleportTimer=null),this._teleportObserver&&(this._teleportObserver.disconnect(),this._teleportObserver=null),typeof this._unsubscribeOnMessage=="function"&&(this._unsubscribeOnMessage(),this._unsubscribeOnMessage=null),this._permissionStatus&&(this._permissionStatus.onchange=null,this._permissionStatus=null)},methods:{tw(e,t){return $(this.locale)(e,t)},setPushStatusKey(e){this.pushStatusKey=e,this.pushStatusRaw=""},setPushStatusError(e,t){const s=e&&typeof e.message=="string"?e.message.trim():"";s?(this.pushStatusKey=null,this.pushStatusRaw=s):this.setPushStatusKey(t)},resolveBasePath(){const e=this.$store?.state?.setup?.setup?.socketio?.path;if(typeof e=="string"&&e.includes("/socket.io")){const t=e.replace(/\/socket\.io.*$/,"");if(t)return t}return typeof window<"u"&&window.location.pathname.startsWith("/ui")?"/ui":"/dashboard"},send(e){this.$socket?.emit?.("widget-action",this.id,e)},checkOrObserveAppBar(){if(typeof document>"u")return;if(document.querySelector("#app-bar-actions")){this.teleportReady=!0;return}if(typeof MutationObserver>"u"||!document.body){console.warn("[NR Connect] #app-bar-actions not found; is the dashboard title bar hidden?");return}const e=new MutationObserver(()=>{this.isUnmounted||document.querySelector("#app-bar-actions")&&(this.teleportReady=!0,e.disconnect(),this._teleportObserver=null,this._teleportTimer&&(clearTimeout(this._teleportTimer),this._teleportTimer=null))});this._teleportObserver=e,e.observe(document.body,{childList:!0,subtree:!0}),this._teleportTimer=setTimeout(()=>{this._teleportTimer=null,this._teleportObserver===e&&(e.disconnect(),this._teleportObserver=null)},1e4),typeof this._teleportTimer.unref=="function"&&this._teleportTimer.unref()},async fetchProfileData(){const e=c.get(this.basePath);if(e&&Date.now()-e.fetchedAt<B)return e.data;if(h.has(this.basePath))return h.get(this.basePath);const t=(async()=>{const s=await fetch(`${this.basePath}/_nrc/me`,{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json","X-Requested-With":"XMLHttpRequest"}});if(!s.ok)throw new Error(`HTTP ${s.status}`);const i=await s.json();return c.set(this.basePath,{fetchedAt:Date.now(),data:i}),i})();h.set(this.basePath,t);try{return await t}finally{h.delete(this.basePath)}},async loadProfile(){try{const e=await this.fetchProfileData();if(this.isUnmounted)return;this.user=e?.user||null,this.local=!!(e?.local??!this.user),this.signOutBaseUrl=e?.signOutBaseUrl||null,this.imgFailed=!1,this.loadError=!1}catch{if(this.isUnmounted)return;this.loadError=!0,this.user=null,this.local=!0,this.signOutBaseUrl=null}finally{this.isUnmounted||(this.loading=!1)}},async loadFirebaseModules(){if(this._firebaseModules)return this._firebaseModules;const[e,t]=await Promise.all([import(`https://www.gstatic.com/firebasejs/${P}/firebase-app.js`),import(`https://www.gstatic.com/firebasejs/${P}/firebase-messaging.js`)]);return this._firebaseModules={appMod:e,msgMod:t},this._firebaseModules},async ensureFirebaseMessaging(){const{appMod:e,msgMod:t}=await this.loadFirebaseModules();if(!await t.isSupported())throw new Error(this.tw("push.statusUnsupported"));const n=e.getApps().find(o=>o.name===k)||e.initializeApp(this.pushConfig.firebaseConfig,k);return this._messaging||(this._messaging=t.getMessaging(n)),{msgMod:t,messaging:this._messaging}},getServiceWorkerScope(){return`${this.basePath}/nr-connect-push-scope`},async getExistingServiceWorkerRegistration(){if(this._swRegistration)return this._swRegistration;if(typeof navigator>"u"||!navigator.serviceWorker||typeof navigator.serviceWorker.getRegistration!="function")return null;try{const e=await navigator.serviceWorker.getRegistration(this.getServiceWorkerScope());if(e&&e.active)return this._swRegistration=e,e}catch{}return null},async ensureServiceWorker(){if(this._swRegistration)return this._swRegistration;const e=`${this.basePath}/nr-connect-push-sw.js`,t=this.getServiceWorkerScope(),s=await navigator.serviceWorker.register(e,{scope:t});return s.active||await new Promise((i,n)=>{const o=s.installing||s.waiting;if(!o){i();return}const a=setTimeout(()=>{n(new Error(this.tw("push.statusSetupTimedOut")))},1e4);o.addEventListener("statechange",()=>{o.state==="activated"?(clearTimeout(a),i()):o.state==="redundant"&&(clearTimeout(a),n(new Error(this.tw("push.statusSetupFailed"))))})}),this._swRegistration=s,s},async ensurePushConfigLoaded(){if(this.pushConfigLoaded)return this.pushConfigured===!0;try{const e=await fetch(`${this.basePath}/_fcm/config`,{credentials:"same-origin"}),t=await e.json();return this.isUnmounted?!1:(this.pushConfigLoaded=!0,!e.ok||!t?.configured||!t?.firebaseConfig||!t?.vapidKey?(this.pushConfigured=!1,this.pushConfig=null,!1):(this.pushConfig=t,this.pushConfigured=!0,!0))}catch{return this.isUnmounted||(this.pushConfigLoaded=!1,this.pushConfigured=!1,this.setPushStatusKey("push.statusConfigLoadFailed")),!1}},async initializePush(){if(!(typeof window>"u")){if(!window.isSecureContext){this.pushSupported=!1,this.pushEnabled=!1,this.setPushStatusKey("push.statusHttpsRequired");return}if(!("serviceWorker"in navigator)||!("PushManager"in window)||!("Notification"in window)){this.pushSupported=!1,this.pushEnabled=!1,this.setPushStatusKey("push.statusUnsupported");return}if(this.pushSupported=!0,Notification.permission==="denied"){this.setPushStatusKey("push.statusBlocked"),this.pushState=!1,this.pushEnabled=!0,this.watchPermissionChanges(),this.props.placement!=="appbar"&&await this.ensurePushConfigLoaded();return}if(Notification.permission==="granted"){const e=await this.getExistingServiceWorkerRegistration();if(this.isUnmounted)return;const t=e?await e.pushManager?.getSubscription?.().catch(()=>null):null;if(this.isUnmounted)return;if(t){const s=await this.ensurePushConfigLoaded();if(this.isUnmounted||!s)return;try{const{msgMod:i,messaging:n}=await this.ensureFirebaseMessaging();if(this.isUnmounted)return;if(this.attachForegroundListener(i,n),this.pushEnabled=!0,this.pushState=!0,this.setPushStatusKey("push.statusSubscribed"),this.watchPermissionChanges(),this.props.autoSyncPush!==!1){const o=await i.getToken(n,{vapidKey:this.pushConfig.vapidKey,serviceWorkerRegistration:e});if(this.isUnmounted)return;if(o){this.currentToken=o;const a=H(this.basePath),u=this.user?.email||"";if(!(a&&a.token===o&&a.email===u&&Date.now()-a.syncedAt<F)){if(await this.syncTokenWithServer(o,"POST"),this.isUnmounted)return;C(this.basePath,o,u)}}}}catch(i){if(this.isUnmounted)return;this.pushState=!1,this.pushEnabled=!0,this.setPushStatusError(i,"push.statusInitFailed")}return}}if(this.pushState=!1,this.setPushStatusKey("push.statusOff"),this.props.placement!=="appbar"){const e=await this.ensurePushConfigLoaded();if(this.isUnmounted||!e)return;this.pushEnabled=!0,this.watchPermissionChanges()}}},async ensurePushReadyForMenu(){if(!(!this.pushFeatureEnabled||!this.pushSupported)&&!this.pushConfigLoaded){const e=await this.ensurePushConfigLoaded();if(this.isUnmounted||!e)return;this.pushEnabled=!0,this.pushStatus||this.setPushStatusKey(Notification.permission==="denied"?"push.statusBlocked":"push.statusOff"),this.watchPermissionChanges()}},attachForegroundListener(e,t){this._unsubscribeOnMessage&&this._unsubscribeOnMessage(),this._unsubscribeOnMessage=e.onMessage(t,s=>{this.send({topic:"push",payload:s})})},async syncTokenWithServer(e,t){const s=await fetch(`${this.basePath}/_fcm/register`,{method:t,credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:e})}),i=await s.json().catch(()=>({}));if(!s.ok)throw new Error(i?.error||this.tw("push.serverReturnedHttp",{status:s.status}));return i},async watchPermissionChanges(){if(!(typeof navigator>"u"||!navigator.permissions||typeof navigator.permissions.query!="function"||this._permissionStatus))try{const e=await navigator.permissions.query({name:"notifications"});if(this.isUnmounted)return;this._permissionStatus=e,e.onchange=()=>{this.syncPermissionState()}}catch{}},syncPermissionState(){typeof Notification>"u"||(Notification.permission==="denied"?(this.pushState=!1,this.currentToken=null,O(this.basePath),this.setPushStatusKey("push.statusBlocked")):this.pushState||this.setPushStatusKey("push.statusOff"))},async unregisterCurrentBrowserPush(){let e=this.currentToken,t=null;this.pushConfig&&(this._messaging||e||Notification.permission==="granted")&&(t=await this.ensureFirebaseMessaging().catch(()=>null));const s=this._swRegistration||await this.getExistingServiceWorkerRegistration();if(!e&&t&&s&&Notification.permission==="granted"&&(e=await t.msgMod.getToken(t.messaging,{vapidKey:this.pushConfig.vapidKey,serviceWorkerRegistration:s}).catch(()=>null)),e&&await this.syncTokenWithServer(e,"DELETE").catch(()=>{}),t&&await t.msgMod.deleteToken(t.messaging).catch(()=>{}),s){const i=await s.pushManager?.getSubscription?.().catch(()=>null);i&&await i.unsubscribe().catch(()=>{})}O(this.basePath),this.currentToken=null},async onPushToggle(e){if(this.pushLoading)return;const t=!!e;let s=null;if(t){if(typeof Notification>"u"||typeof Notification.requestPermission!="function"){this.pushState=!1,this.setPushStatusKey("push.statusUnsupported");return}s=q()}this.pushLoading=!0,this.pushEnabled=!1,this.setPushStatusKey(t?"push.statusRequesting":"push.statusUpdating");try{if(t){const n=await s;if(this.isUnmounted)return;if(n!=="granted"){this.pushState=!1,this.setPushStatusKey(n==="denied"?"push.statusBlocked":"push.statusDismissed");return}}const i=await this.ensurePushConfigLoaded();if(this.isUnmounted)return;if(!i)throw new Error(this.tw("push.statusNotConfigured"));if(t){const{msgMod:n,messaging:o}=await this.ensureFirebaseMessaging();if(this.isUnmounted)return;const a=await this.ensureServiceWorker();if(this.isUnmounted)return;this.attachForegroundListener(n,o);const u=await n.getToken(o,{vapidKey:this.pushConfig.vapidKey,serviceWorkerRegistration:a});if(this.isUnmounted)return;if(!u)throw new Error(this.tw("push.statusRegisterFailed"));if(await this.syncTokenWithServer(u,"POST"),this.isUnmounted)return;C(this.basePath,u,this.user?.email||""),this.currentToken=u,this.pushState=!0,this.setPushStatusKey("push.statusSubscribed"),this.send({topic:"push_subscribed",payload:{subscribed:!0}})}else{if(await this.unregisterCurrentBrowserPush(),this.isUnmounted)return;this.pushState=!1,this.setPushStatusKey("push.statusUnsubscribed"),this.send({topic:"push_unsubscribed",payload:{subscribed:!1}})}}catch(i){if(this.isUnmounted)return;this.pushState=!t,this.setPushStatusError(i,"push.statusUpdateFailed")}finally{this.isUnmounted||(this.pushLoading=!1,this.pushEnabled=!0)}},attachSessionRecoveryListeners(){this._sessionRecoveryListenersAttached||(this._sessionRecoveryListenersAttached=!0,typeof document<"u"&&typeof document.addEventListener=="function"&&(this._onVisibilityChange=()=>{document.visibilityState==="visible"&&this.recoverSessionIfNeeded("visibility")},document.addEventListener("visibilitychange",this._onVisibilityChange)),typeof window<"u"&&typeof window.addEventListener=="function"&&(this._onOnline=()=>{this.recoverSessionIfNeeded("online")},window.addEventListener("online",this._onOnline)),typeof this.$socket?.on=="function"&&(this._onSocketConnectError=()=>{this.recoverSessionIfNeeded("socket_error")},this.$socket.on("connect_error",this._onSocketConnectError)))},detachSessionRecoveryListeners(){this._sessionRecoveryListenersAttached&&(this._sessionRecoveryListenersAttached=!1,this._onVisibilityChange&&typeof document<"u"&&(document.removeEventListener?.("visibilitychange",this._onVisibilityChange),this._onVisibilityChange=null),this._onOnline&&typeof window<"u"&&(window.removeEventListener?.("online",this._onOnline),this._onOnline=null),this._onSocketConnectError&&(typeof this.$socket?.off=="function"?this.$socket.off("connect_error",this._onSocketConnectError):typeof this.$socket?.removeListener=="function"&&this.$socket.removeListener("connect_error",this._onSocketConnectError),this._onSocketConnectError=null))},async recoverSessionIfNeeded(e){if(this.isUnmounted||this.local||this.signingOut||!this.edgeRefreshUrl||e==="visibility"&&typeof document<"u"&&document.visibilityState!=="visible")return"skipped";if(!d){if(Date.now()-m<D)return"cooldown";m=Date.now();const s=this.basePath,i=this.edgeRefreshUrl;d=(async()=>{try{const n=await fetch(`${s}/_nrc/me`,{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json","X-Requested-With":"XMLHttpRequest"}});if(n.ok){try{const a=await n.json();a&&typeof a=="object"&&c.set(s,{fetchedAt:Date.now(),data:a})}catch{}return"valid"}if(n.status!==401)return"transient_error";const o=await fetch(i,{method:"POST",credentials:"include",cache:"no-store"});return o.ok?(c.delete(s),"refreshed"):o.status===401?"unauthenticated":"transient_error"}catch{return"transient_error"}finally{d=null}})()}const t=await d;if(this.isUnmounted||this.signingOut)return t;if(t==="valid"||t==="refreshed"){if(this.$socket?.disconnected&&typeof this.$socket.connect=="function")try{this.$socket.connect()}catch{}t==="refreshed"&&this.loadProfile()}else if(t==="unauthenticated"){if(b)return t;b=!0,this.signingOut=!0,c.clear(),h.clear();try{this.$socket?.disconnect?.()}catch{}const s=await this.clearEdgeSession().catch(()=>null),i=typeof window<"u"?window.location.origin:"";this.navigateTo(s||`${i}${this.basePath}`)}return t},navigateTo(e){typeof window>"u"||!window.location||!e||(typeof window.location.replace=="function"?window.location.replace(e):window.location.assign(e))},async clearPortalSession(){if(!this.signOutSessionUrl)return!1;try{return!!(await fetch(this.signOutSessionUrl,{method:"DELETE",credentials:"include",cache:"no-store"}))?.ok}catch{return!1}},async clearEdgeSession(){try{const e=await fetch(`${this.basePath}/_nrc/signout`,{method:"POST",credentials:"same-origin",cache:"no-store"});if(!e?.ok)return null;const t=e.headers?.get?.("content-type")||"";if(t&&!t.toLowerCase().includes("application/json"))return null;const s=await e.json().catch(()=>null);if(s?.ok===!0&&typeof s.signedOutUrl=="string"&&s.signedOutUrl.startsWith("/")&&!/^\/[\\/]/.test(s.signedOutUrl)){const i=typeof window<"u"&&window.location?.origin?window.location.origin:"https://localhost";try{if(new URL(s.signedOutUrl,i).origin===i)return s.signedOutUrl}catch{return null}}return null}catch{return null}},async onSignOutClick(e){if(e&&typeof e.preventDefault=="function"&&e.preventDefault(),!this.signOutHref||this.signingOut)return;this.signingOut=!0,z();let t=!1,s=null;try{(this.pushState||this.currentToken)&&await Promise.race([this.unregisterCurrentBrowserPush().catch(()=>{}),new Promise(n=>setTimeout(n,M))]);const i=(n,o)=>{let a;return Promise.race([n.finally(()=>clearTimeout(a)),new Promise(u=>{a=setTimeout(()=>u(o),I)})])};[t,s]=await Promise.all([i(this.clearPortalSession(),!1),i(this.clearEdgeSession(),null)])}finally{try{this.$socket?.disconnect?.()}catch{}const i=typeof window<"u"?window.location.origin:"";t&&s?this.navigateTo(s):t?this.navigateTo(`${i}${this.basePath}`):this.navigateTo(this.signOutHref)}},renderAvatar(e){const t=r.resolveComponent("v-avatar"),s=r.resolveComponent("v-icon");return r.h(t,{size:e,color:"primary"},()=>this.loading?r.h("span",{class:"nrc-profile-initials"},""):this.showPhoto?r.h("img",{src:this.user.photoUrl,alt:"",referrerpolicy:"no-referrer",onError:()=>{this.imgFailed=!0},style:"width:100%;height:100%;object-fit:cover"}):this.initials?r.h("span",{class:"nrc-profile-initials"},this.initials):r.h(s,{icon:"mdi-account"}))},renderIdentityDetails(){const e=r.resolveComponent("v-chip"),t=[r.h("div",{class:"nrc-profile-name"},this.displayName)];this.props.showRole!==!1&&this.user?.role&&!this.local&&t.push(r.h(e,{size:"x-small",variant:"tonal",color:"primary",label:!0,class:"nrc-profile-role"},()=>this.roleLabel));const s=[r.h("div",{class:"nrc-profile-name-row"},t)];return this.props.showEmail!==!1&&this.user?.email&&s.push(r.h("div",{class:"nrc-profile-email"},this.user.email)),this.loadError?s.push(r.h("div",{class:"nrc-profile-local"},this.tw("account.loadError"))):this.local&&!this.user&&s.push(r.h("div",{class:"nrc-profile-local"},this.tw("account.directConnection"))),s},renderPushSwitch(){if(!this.showPushSection)return null;const e=r.resolveComponent("v-icon"),t=!this.pushEnabled||!this.pushSupported||this.pushLoading||this.state?.enabled===!1,s=[r.h("span",{class:"nrc-profile-push-label"},this.pushLabel)];this.displayedPushStatus&&s.push(r.h("span",{class:"nrc-profile-push-status"},this.displayedPushStatus));const i=["nrc-profile-push-btn",this.pushState?"nrc-profile-push-btn--on":"",this.pushBlocked?"nrc-profile-push-btn--blocked":""].filter(Boolean);return r.h("div",{class:"nrc-profile-push"},[r.h("button",{type:"button",role:"switch","aria-checked":String(this.pushState),"aria-busy":String(this.pushLoading),"aria-label":`${this.pushLabel}: ${this.pushPillText}`,disabled:t,class:i,onClick:()=>{if(t)return;const n=!this.pushState;this.pushState=n,this.onPushToggle(n)}},[r.h("span",{class:"nrc-profile-bell-badge","aria-hidden":"true"},[r.h(e,{icon:this.pushBellIcon,size:18})]),r.h("span",{class:"nrc-profile-push-copy"},s),r.h("span",{class:"nrc-profile-push-pill"},[this.pushLoading?r.h("span",{class:"nrc-profile-spinner","aria-hidden":"true"}):this.pushPillText])])])},renderSignOutButton(e=!1){if(!this.signOutHref)return null;const t=r.resolveComponent("v-btn");return r.h(t,{type:"button",variant:e?"text":"tonal",size:"small",block:e,rounded:"lg",prependIcon:"mdi-logout",disabled:this.signingOut,loading:this.signingOut,class:"nrc-profile-signout",onClick:s=>this.onSignOutClick(s)},()=>this.tw("account.buttons.signOut"))}},render(){if(this.state?.visible===!1)return null;if(this.props.placement==="appbar"){if(!this.teleportReady)return null;const t=r.resolveComponent("v-menu"),s=r.resolveComponent("v-btn"),i=r.resolveComponent("v-card"),n=[r.h("div",{class:"nrc-profile-header"},[this.renderAvatar(44),r.h("div",{class:"nrc-profile-text"},this.loading?[]:this.renderIdentityDetails())])];if(!this.loading){const a=this.renderPushSwitch();a&&(n.push(r.h("div",{class:"nrc-profile-divider"})),n.push(r.h("div",{class:"nrc-profile-actions"},[a])));const u=this.renderSignOutButton(!0);u&&(n.push(r.h("div",{class:"nrc-profile-divider"})),n.push(r.h("div",{class:"nrc-profile-signout-row"},[u])))}const o=r.h(t,{location:"bottom end",offset:8,closeOnContentClick:!1,"onUpdate:modelValue":a=>{a&&this.ensurePushReadyForMenu()}},{activator:({props:a})=>r.h(s,{...a,icon:!0,variant:"text","aria-label":this.tw("account.triggerAria",{name:this.displayName}),class:"nrc-profile-trigger"},()=>this.renderAvatar(32)),default:()=>r.h(i,{width:280,rounded:"lg",elevation:6,class:"nrc-profile-menu nrc-profile-menu-card"},()=>r.h("div",{class:"nrc-profile nrc-profile--menu"},n))});return r.h(r.Teleport,{to:"#app-bar-actions"},[o])}const e=[r.h("div",{class:"nrc-profile-header"},[this.renderAvatar(40),r.h("div",{class:"nrc-profile-text"},this.loading?[]:this.renderIdentityDetails())])];if(!this.loading){const t=this.renderPushSwitch();t&&e.push(t);const s=this.renderSignOutButton(!1);s&&e.push(s)}return r.h("div",{class:"nrc-profile nrc-profile--group"},e)}};l.UINrConnectProfile=W,Object.defineProperty(l,Symbol.toStringTag,{value:"Module"})}));
