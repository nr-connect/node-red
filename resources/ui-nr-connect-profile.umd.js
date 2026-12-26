(function(e,t){typeof exports==`object`&&typeof module<`u`?t(exports,require("vue")):typeof define==`function`&&define.amd?define([`exports`,`vue`],t):(e=typeof globalThis<`u`?globalThis:e||self,t(e[`ui-nr-connect-profile`]={},e.Vue))})(this,function(e,t){Object.defineProperty(e,Symbol.toStringTag,{value:`Module`});var n={account:{unavailable:`Profile unavailable`,localAccess:`Local access`,loadError:`Could not load account details`,directConnection:`Direct connection`,triggerAria:`Account: {name}`,buttons:{signOut:`Sign out`}},roles:{admin:`Admin`,operator:`Operator`,viewer:`Viewer`},push:{defaultLabel:`Push Notifications`,pills:{na:`N/A`,blocked:`Blocked`,on:`On`,off:`Off`},statusOff:`Off — toggle to enable push alerts`,statusBlocked:`Notifications blocked in browser settings — allow in site settings`,statusSubscribed:`Subscribed for push alerts`,statusUnsubscribed:`Unsubscribed from push alerts`,statusHttpsRequired:`Push notifications require HTTPS`,statusUnsupported:`Push notifications are not supported in this browser`,statusRequesting:`Requesting notification permission...`,statusUpdating:`Updating push subscription...`,statusDismissed:`Permission prompt dismissed`,statusConfigLoadFailed:`Unable to load push configuration`,statusNotConfigured:`Push notifications are not configured on the portal`,statusRegisterFailed:`Could not register this browser for push notifications`,statusUpdateFailed:`Failed to update push subscription`,statusInitFailed:`Push initialization failed`,statusSetupTimedOut:`Push notification setup timed out`,statusSetupFailed:`Push notification setup failed`,serverReturnedHttp:`Server returned HTTP {status}`}},r={account:{unavailable:`Profil nicht verfügbar`,localAccess:`Lokaler Zugriff`,loadError:`Kontodetails konnten nicht geladen werden`,directConnection:`Direkte Verbindung`,triggerAria:`Konto: {name}`,buttons:{signOut:`Abmelden`}},roles:{admin:`Admin`,operator:`Operator`,viewer:`Betrachter`},push:{defaultLabel:`Push-Mitteilungen`,pills:{na:`N/V`,blocked:`Blockiert`,on:`Ein`,off:`Aus`},statusOff:`Aus — zum Aktivieren umschalten`,statusBlocked:`In den Browsereinstellungen blockiert — für diese Seite erlauben`,statusSubscribed:`Für Push-Mitteilungen angemeldet`,statusUnsubscribed:`Von Push-Mitteilungen abgemeldet`,statusHttpsRequired:`Push-Mitteilungen erfordern HTTPS`,statusUnsupported:`Push-Mitteilungen werden in diesem Browser nicht unterstützt`,statusRequesting:`Berechtigung wird angefordert...`,statusUpdating:`Push-Abo wird aktualisiert...`,statusDismissed:`Berechtigungsabfrage geschlossen`,statusConfigLoadFailed:`Push-Konfiguration konnte nicht geladen werden`,statusNotConfigured:`Push-Mitteilungen sind im Portal nicht konfiguriert`,statusRegisterFailed:`Browser konnte nicht für Push registriert werden`,statusUpdateFailed:`Push-Abo konnte nicht aktualisiert werden`,statusInitFailed:`Push-Initialisierung fehlgeschlagen`,statusSetupTimedOut:`Zeitüberschreitung bei der Push-Einrichtung`,statusSetupFailed:`Push-Einrichtung fehlgeschlagen`,serverReturnedHttp:`Serverantwort: HTTP {status}`}},i={account:{unavailable:`Profil indisponible`,localAccess:`Accès local`,loadError:`Impossible de charger les détails du compte`,directConnection:`Connexion directe`,triggerAria:`Compte : {name}`,buttons:{signOut:`Se déconnecter`}},roles:{admin:`Admin`,operator:`Opérateur`,viewer:`Lecteur`},push:{defaultLabel:`Notifications push`,pills:{na:`N/D`,blocked:`Bloqué`,on:`Activé`,off:`Désactivé`},statusOff:`Désactivé — activer pour recevoir les alertes`,statusBlocked:`Notifications bloquées dans le navigateur — autorisez ce site`,statusSubscribed:`Abonné aux notifications push`,statusUnsubscribed:`Désabonné des notifications push`,statusHttpsRequired:`Les notifications push nécessitent HTTPS`,statusUnsupported:`Notifications push non prises en charge par ce navigateur`,statusRequesting:`Demande d'autorisation en cours...`,statusUpdating:`Mise à jour de l'abonnement push...`,statusDismissed:`Demande d'autorisation ignorée`,statusConfigLoadFailed:`Impossible de charger la configuration push`,statusNotConfigured:`Les notifications push ne sont pas configurées sur le portail`,statusRegisterFailed:`Impossible d'enregistrer ce navigateur pour le push`,statusUpdateFailed:`Échec de la mise à jour de l'abonnement push`,statusInitFailed:`Échec de l'initialisation push`,statusSetupTimedOut:`Délai d'attente dépassé lors de la configuration push`,statusSetupFailed:`Échec de la configuration push`,serverReturnedHttp:`Le serveur a renvoyé HTTP {status}`}},a={account:{unavailable:`Profilo non disponibile`,localAccess:`Accesso locale`,loadError:`Impossibile caricare i dettagli dell'account`,directConnection:`Connessione diretta`,triggerAria:`Account: {name}`,buttons:{signOut:`Disconnetti`}},roles:{admin:`Admin`,operator:`Operatore`,viewer:`Visitatore`},push:{defaultLabel:`Notifiche push`,pills:{na:`N/D`,blocked:`Bloccate`,on:`Attive`,off:`Disattive`},statusOff:`Disattive — attiva per ricevere gli avvisi push`,statusBlocked:`Notifiche bloccate nel browser — consenti nelle impostazioni del sito`,statusSubscribed:`Iscritto agli avvisi push`,statusUnsubscribed:`Disiscritto dagli avvisi push`,statusHttpsRequired:`Le notifiche push richiedono HTTPS`,statusUnsupported:`Notifiche push non supportate in questo browser`,statusRequesting:`Richiesta autorizzazione notifiche...`,statusUpdating:`Aggiornamento iscrizione push...`,statusDismissed:`Richiesta di autorizzazione chiusa`,statusConfigLoadFailed:`Impossibile caricare la configurazione push`,statusNotConfigured:`Le notifiche push non sono configurate sul portale`,statusRegisterFailed:`Impossibile registrare questo browser per le notifiche push`,statusUpdateFailed:`Aggiornamento iscrizione push non riuscito`,statusInitFailed:`Inizializzazione push non riuscita`,statusSetupTimedOut:`Configurazione notifiche push scaduta`,statusSetupFailed:`Configurazione notifiche push non riuscita`,serverReturnedHttp:`Il server ha restituito HTTP {status}`}},o={account:{unavailable:`Profiel niet beschikbaar`,localAccess:`Lokale toegang`,loadError:`Kan accountgegevens niet laden`,directConnection:`Directe verbinding`,triggerAria:`Account: {name}`,buttons:{signOut:`Uitloggen`}},roles:{admin:`Admin`,operator:`Operator`,viewer:`Kijker`},push:{defaultLabel:`Pushmeldingen`,pills:{na:`N.v.t.`,blocked:`Geblokkeerd`,on:`Aan`,off:`Uit`},statusOff:`Uit — schakel in voor pushmeldingen`,statusBlocked:`Meldingen geblokkeerd in browser — sta toe in site-instellingen`,statusSubscribed:`Geabonneerd op pushmeldingen`,statusUnsubscribed:`Afgemeld voor pushmeldingen`,statusHttpsRequired:`Pushmeldingen vereisen HTTPS`,statusUnsupported:`Pushmeldingen worden niet ondersteund in deze browser`,statusRequesting:`Toestemming voor meldingen vragen...`,statusUpdating:`Push-abonnement bijwerken...`,statusDismissed:`Toestemmingsvenster gesloten`,statusConfigLoadFailed:`Kan pushconfiguratie niet laden`,statusNotConfigured:`Pushmeldingen zijn niet geconfigureerd op het portaal`,statusRegisterFailed:`Kan deze browser niet registreren voor pushmeldingen`,statusUpdateFailed:`Bijwerken van push-abonnement mislukt`,statusInitFailed:`Push-initialisatie mislukt`,statusSetupTimedOut:`Time-out bij instellen van pushmeldingen`,statusSetupFailed:`Instellen van pushmeldingen mislukt`,serverReturnedHttp:`Server gaf HTTP {status} terug`}},s=[`en`,`de`,`fr`,`it`,`nl`],c=`__nr_connect_locale`,l={en:n,de:r,fr:i,it:a,nl:o},u=new Set(s);function d(e){if(typeof e!=`string`)return null;let t=e.trim().toLowerCase().replace(/_/g,`-`);if(!t)return null;if(u.has(t))return t;let n=t.split(`-`)[0];return n&&u.has(n)?n:null}function f(){if(typeof document>`u`||typeof document.cookie!=`string`)return null;let e=c.replace(/[.*+?^${}()|[\]\\]/g,`\\$&`),t=RegExp(`(?:^|;\\s*)${e}=([^;]*)`).exec(document.cookie);if(!t)return null;try{return d(decodeURIComponent(t[1]))}catch{return null}}function p(e){let t=d(e);if(t)return t;let n=f();if(n)return n;if(typeof navigator<`u`){let e=Array.isArray(navigator.languages)&&navigator.languages.length>0?navigator.languages:navigator.language?[navigator.language]:[];for(let t of e){let e=d(t);if(e)return e}}return`en`}function m(e,t){let n=t.split(`.`),r=e;for(let e of n){if(!r||typeof r!=`object`||!(e in r))return;r=r[e]}return r}function h(e){let t=l[e]||l.en;return(e,n)=>{let r=m(t,e)??m(l.en,e);return typeof r==`string`?n?r.replace(/\{([a-zA-Z0-9_]+)\}/g,(e,t)=>Object.prototype.hasOwnProperty.call(n,t)?String(n[t]):e):r:e}}var g=`ui-nr-connect-profile-styles`,_=`13.3.0`,v=`nr-connect-push`,y=6e4,b=432e5,x=1500,S=4e3,C=15e3,w=new Map,T=new Map,E=null,D=0,O=!1;function k(){w.clear(),T.clear(),E=null,D=0,O=!1}function A(){if(typeof document>`u`||document.getElementById(g))return;let e=document.createElement(`style`);e.id=g,e.textContent=`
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
`,document.head.appendChild(e)}function j(e,t){let n=typeof e==`string`?e.trim():``;if(n){let e=n.split(/\s+/).filter(Boolean);if(e.length===1)return e[0].charAt(0).toUpperCase();if(e.length>1)return(e[0].charAt(0)+e[e.length-1].charAt(0)).toUpperCase()}let r=typeof t==`string`?t.trim():``;return r?r.charAt(0).toUpperCase():``}function M(){if(typeof Notification>`u`||typeof Notification.requestPermission!=`function`)return Promise.resolve(`denied`);try{let e=!1,t,n=new Promise(n=>{t=t=>{e||(e=!0,n(t||Notification.permission||`default`))}}),r=Notification.requestPermission(e=>{t(e)});return r&&typeof r.then==`function`&&r.then(e=>t(e),()=>t(Notification.permission===`granted`?`granted`:`denied`)),n}catch{return Promise.resolve(`denied`)}}function N(e){return`nrc_push_sync_v1:${typeof window<`u`?window.location.origin:``}${e}`}function P(e){try{if(typeof localStorage>`u`)return null;let t=localStorage.getItem(N(e));if(!t)return null;let n=JSON.parse(t);if(n&&typeof n.token==`string`&&typeof n.syncedAt==`number`)return n}catch{}return null}function F(e,t,n){try{if(typeof localStorage>`u`)return;localStorage.setItem(N(e),JSON.stringify({token:t,email:n||``,syncedAt:Date.now()}))}catch{}}function I(e){try{if(typeof localStorage>`u`)return;localStorage.removeItem(N(e))}catch{}}e.UINrConnectProfile={name:`UINrConnectProfile`,inject:{$socket:{default:null}},props:{id:{type:String,required:!0},props:{type:Object,default:()=>({})},state:{type:Object,default:()=>({enabled:!0,visible:!0})}},data(){return{loading:!0,user:null,local:!0,signOutBaseUrl:null,imgFailed:!1,basePath:`/dashboard`,teleportReady:!1,loadError:!1,isUnmounted:!1,pushConfig:null,pushConfigLoaded:!1,pushConfigured:null,pushSupported:!0,pushState:!1,pushEnabled:!1,pushLoading:!1,pushStatusKey:null,pushStatusRaw:``,currentToken:null,signingOut:!1}},computed:{locale(){return p(this.props?.locale)},pushStatus(){return this.pushStatusKey?this.tw(this.pushStatusKey):this.pushStatusRaw||``},displayName(){return this.loadError?this.tw(`account.unavailable`):this.user?.name||this.user?.email||this.tw(`account.localAccess`)},initials(){return j(this.user?.name,this.user?.email)},showPhoto(){return!!this.user?.photoUrl&&!this.imgFailed},signOutHref(){if(this.local||!this.signOutBaseUrl||this.props.showSignOut===!1)return null;let e=typeof window<`u`?window.location.origin:``;return`${this.signOutBaseUrl}?redirect=${encodeURIComponent(e+this.basePath)}`},signOutSessionUrl(){if(!this.signOutBaseUrl)return null;try{return new URL(`/api/auth/session`,this.signOutBaseUrl).href}catch{return null}},edgeRefreshUrl(){if(!this.signOutBaseUrl)return null;try{return new URL(`/api/auth/edge-refresh`,this.signOutBaseUrl).href}catch{return null}},roleLabel(){let e=this.user?.role;if(typeof e!=`string`||!e)return``;let t=e.trim().toLowerCase();return t===`admin`||t===`operator`||t===`viewer`?this.tw(`roles.${t}`):e.charAt(0).toUpperCase()+e.slice(1)},pushFeatureEnabled(){return this.props.showPushToggle!==!1&&!this.loading&&!!this.user?.email},showPushSection(){return this.pushFeatureEnabled?!this.pushSupported||this.pushConfigured===!0:!1},pushLabel(){let e=typeof this.props.pushLabel==`string`?this.props.pushLabel.trim():``;return!e||e===`Push Notifications`?this.tw(`push.defaultLabel`):this.props.pushLabel},displayedPushStatus(){return this.props.showPushStatus===!1?``:this.pushStatus},pushBlocked(){return!this.pushSupported||typeof Notification<`u`&&Notification.permission===`denied`||this.pushStatusKey===`push.statusBlocked`},pushBellIcon(){return this.pushBlocked?`mdi-bell-off-outline`:this.pushState?`mdi-bell-ring`:`mdi-bell-outline`},pushPillText(){return this.pushSupported?this.pushBlocked?this.tw(`push.pills.blocked`):this.pushState?this.tw(`push.pills.on`):this.tw(`push.pills.off`):this.tw(`push.pills.na`)}},async mounted(){if(A(),this.basePath=this.resolveBasePath(),this.props.placement===`appbar`){if(await(0,t.nextTick)(),this.isUnmounted)return;this.checkOrObserveAppBar()}await this.loadProfile(),this.isUnmounted||(!this.local&&this.edgeRefreshUrl&&this.attachSessionRecoveryListeners(),this.pushFeatureEnabled&&await this.initializePush())},unmounted(){this.isUnmounted=!0,this.detachSessionRecoveryListeners(),this._teleportTimer&&=(clearTimeout(this._teleportTimer),null),this._teleportObserver&&=(this._teleportObserver.disconnect(),null),typeof this._unsubscribeOnMessage==`function`&&(this._unsubscribeOnMessage(),this._unsubscribeOnMessage=null),this._permissionStatus&&=(this._permissionStatus.onchange=null,null)},methods:{tw(e,t){return h(this.locale)(e,t)},setPushStatusKey(e){this.pushStatusKey=e,this.pushStatusRaw=``},setPushStatusError(e,t){let n=e&&typeof e.message==`string`?e.message.trim():``;n?(this.pushStatusKey=null,this.pushStatusRaw=n):this.setPushStatusKey(t)},resolveBasePath(){let e=this.$store?.state?.setup?.setup?.socketio?.path;if(typeof e==`string`&&e.includes(`/socket.io`)){let t=e.replace(/\/socket\.io.*$/,``);if(t)return t}return typeof window<`u`&&window.location.pathname.startsWith(`/ui`)?`/ui`:`/dashboard`},send(e){this.$socket?.emit?.(`widget-action`,this.id,e)},checkOrObserveAppBar(){if(typeof document>`u`)return;if(document.querySelector(`#app-bar-actions`)){this.teleportReady=!0;return}if(typeof MutationObserver>`u`||!document.body){console.warn(`[NR Connect] #app-bar-actions not found; is the dashboard title bar hidden?`);return}let e=new MutationObserver(()=>{this.isUnmounted||document.querySelector(`#app-bar-actions`)&&(this.teleportReady=!0,e.disconnect(),this._teleportObserver=null,this._teleportTimer&&=(clearTimeout(this._teleportTimer),null))});this._teleportObserver=e,e.observe(document.body,{childList:!0,subtree:!0}),this._teleportTimer=setTimeout(()=>{this._teleportTimer=null,this._teleportObserver===e&&(e.disconnect(),this._teleportObserver=null)},1e4),typeof this._teleportTimer.unref==`function`&&this._teleportTimer.unref()},async fetchProfileData(){let e=w.get(this.basePath);if(e&&Date.now()-e.fetchedAt<y)return e.data;if(T.has(this.basePath))return T.get(this.basePath);let t=(async()=>{let e=await fetch(`${this.basePath}/_nrc/me`,{credentials:`same-origin`,cache:`no-store`,headers:{Accept:`application/json`,"X-Requested-With":`XMLHttpRequest`}});if(!e.ok)throw Error(`HTTP ${e.status}`);let t=await e.json();return w.set(this.basePath,{fetchedAt:Date.now(),data:t}),t})();T.set(this.basePath,t);try{return await t}finally{T.delete(this.basePath)}},async loadProfile(){try{let e=await this.fetchProfileData();if(this.isUnmounted)return;this.user=e?.user||null,this.local=!!(e?.local??!this.user),this.signOutBaseUrl=e?.signOutBaseUrl||null,this.imgFailed=!1,this.loadError=!1}catch{if(this.isUnmounted)return;this.loadError=!0,this.user=null,this.local=!0,this.signOutBaseUrl=null}finally{this.isUnmounted||(this.loading=!1)}},async loadFirebaseModules(){if(this._firebaseModules)return this._firebaseModules;let[e,t]=await Promise.all([import(`https://www.gstatic.com/firebasejs/${_}/firebase-app.js`),import(`https://www.gstatic.com/firebasejs/${_}/firebase-messaging.js`)]);return this._firebaseModules={appMod:e,msgMod:t},this._firebaseModules},async ensureFirebaseMessaging(){let{appMod:e,msgMod:t}=await this.loadFirebaseModules();if(!await t.isSupported())throw Error(this.tw(`push.statusUnsupported`));let n=e.getApps().find(e=>e.name===v)||e.initializeApp(this.pushConfig.firebaseConfig,v);return this._messaging||=t.getMessaging(n),{msgMod:t,messaging:this._messaging}},getServiceWorkerScope(){return`${this.basePath}/nr-connect-push-scope`},async getExistingServiceWorkerRegistration(){if(this._swRegistration)return this._swRegistration;if(typeof navigator>`u`||!navigator.serviceWorker||typeof navigator.serviceWorker.getRegistration!=`function`)return null;try{let e=await navigator.serviceWorker.getRegistration(this.getServiceWorkerScope());if(e&&e.active)return this._swRegistration=e,e}catch{}return null},async ensureServiceWorker(){if(this._swRegistration)return this._swRegistration;let e=`${this.basePath}/nr-connect-push-sw.js`,t=this.getServiceWorkerScope(),n=await navigator.serviceWorker.register(e,{scope:t});return n.active||await new Promise((e,t)=>{let r=n.installing||n.waiting;if(!r){e();return}let i=setTimeout(()=>{t(Error(this.tw(`push.statusSetupTimedOut`)))},1e4);r.addEventListener(`statechange`,()=>{r.state===`activated`?(clearTimeout(i),e()):r.state===`redundant`&&(clearTimeout(i),t(Error(this.tw(`push.statusSetupFailed`))))})}),this._swRegistration=n,n},async ensurePushConfigLoaded(){if(this.pushConfigLoaded)return this.pushConfigured===!0;try{let e=await fetch(`${this.basePath}/_fcm/config`,{credentials:`same-origin`}),t=await e.json();return!this.isUnmounted&&(this.pushConfigLoaded=!0,!e.ok||!t?.configured||!t?.firebaseConfig||!t?.vapidKey?(this.pushConfigured=!1,this.pushConfig=null,!1):(this.pushConfig=t,this.pushConfigured=!0,!0))}catch{return this.isUnmounted||(this.pushConfigLoaded=!1,this.pushConfigured=!1,this.setPushStatusKey(`push.statusConfigLoadFailed`)),!1}},async initializePush(){if(typeof window<`u`){if(!window.isSecureContext)this.pushSupported=!1,this.pushEnabled=!1,this.setPushStatusKey(`push.statusHttpsRequired`);else if(!(`serviceWorker`in navigator)||!(`PushManager`in window)||!(`Notification`in window))this.pushSupported=!1,this.pushEnabled=!1,this.setPushStatusKey(`push.statusUnsupported`);else if(this.pushSupported=!0,Notification.permission===`denied`)this.setPushStatusKey(`push.statusBlocked`),this.pushState=!1,this.pushEnabled=!0,this.watchPermissionChanges(),this.props.placement!==`appbar`&&await this.ensurePushConfigLoaded();else{if(Notification.permission===`granted`){let e=await this.getExistingServiceWorkerRegistration();if(this.isUnmounted)return;let t=e?await e.pushManager?.getSubscription?.().catch(()=>null):null;if(this.isUnmounted)return;if(t){let t=await this.ensurePushConfigLoaded();if(this.isUnmounted||!t)return;try{let{msgMod:t,messaging:n}=await this.ensureFirebaseMessaging();if(this.isUnmounted)return;if(this.attachForegroundListener(t,n),this.pushEnabled=!0,this.pushState=!0,this.setPushStatusKey(`push.statusSubscribed`),this.watchPermissionChanges(),this.props.autoSyncPush!==!1){let r=await t.getToken(n,{vapidKey:this.pushConfig.vapidKey,serviceWorkerRegistration:e});if(this.isUnmounted)return;if(r){this.currentToken=r;let e=P(this.basePath),t=this.user?.email||``;if(!(e&&e.token===r&&e.email===t&&Date.now()-e.syncedAt<b)){if(await this.syncTokenWithServer(r,`POST`),this.isUnmounted)return;F(this.basePath,r,t)}}}}catch(e){if(this.isUnmounted)return;this.pushState=!1,this.pushEnabled=!0,this.setPushStatusError(e,`push.statusInitFailed`)}return}}if(this.pushState=!1,this.setPushStatusKey(`push.statusOff`),this.props.placement!==`appbar`){let e=await this.ensurePushConfigLoaded();if(this.isUnmounted||!e)return;this.pushEnabled=!0,this.watchPermissionChanges()}}}},async ensurePushReadyForMenu(){if(this.pushFeatureEnabled&&this.pushSupported&&!this.pushConfigLoaded){let e=await this.ensurePushConfigLoaded();if(this.isUnmounted||!e)return;this.pushEnabled=!0,this.pushStatus||this.setPushStatusKey(Notification.permission===`denied`?`push.statusBlocked`:`push.statusOff`),this.watchPermissionChanges()}},attachForegroundListener(e,t){this._unsubscribeOnMessage&&this._unsubscribeOnMessage(),this._unsubscribeOnMessage=e.onMessage(t,e=>{this.send({topic:`push`,payload:e})})},async syncTokenWithServer(e,t){let n=await fetch(`${this.basePath}/_fcm/register`,{method:t,credentials:`same-origin`,headers:{"Content-Type":`application/json`},body:JSON.stringify({token:e})}),r=await n.json().catch(()=>({}));if(!n.ok)throw Error(r?.error||this.tw(`push.serverReturnedHttp`,{status:n.status}));return r},async watchPermissionChanges(){if(typeof navigator<`u`&&navigator.permissions&&typeof navigator.permissions.query==`function`&&!this._permissionStatus)try{let e=await navigator.permissions.query({name:`notifications`});if(this.isUnmounted)return;this._permissionStatus=e,e.onchange=()=>{this.syncPermissionState()}}catch{}},syncPermissionState(){typeof Notification<`u`&&(Notification.permission===`denied`?(this.pushState=!1,this.currentToken=null,I(this.basePath),this.setPushStatusKey(`push.statusBlocked`)):this.pushState||this.setPushStatusKey(`push.statusOff`))},async unregisterCurrentBrowserPush(){let e=this.currentToken,t=null;this.pushConfig&&(this._messaging||e||Notification.permission===`granted`)&&(t=await this.ensureFirebaseMessaging().catch(()=>null));let n=this._swRegistration||await this.getExistingServiceWorkerRegistration();if(!e&&t&&n&&Notification.permission===`granted`&&(e=await t.msgMod.getToken(t.messaging,{vapidKey:this.pushConfig.vapidKey,serviceWorkerRegistration:n}).catch(()=>null)),e&&await this.syncTokenWithServer(e,`DELETE`).catch(()=>{}),t&&await t.msgMod.deleteToken(t.messaging).catch(()=>{}),n){let e=await n.pushManager?.getSubscription?.().catch(()=>null);e&&await e.unsubscribe().catch(()=>{})}I(this.basePath),this.currentToken=null},async onPushToggle(e){if(this.pushLoading)return;let t=!!e,n=null;if(t){if(typeof Notification>`u`||typeof Notification.requestPermission!=`function`){this.pushState=!1,this.setPushStatusKey(`push.statusUnsupported`);return}n=M()}this.pushLoading=!0,this.pushEnabled=!1,this.setPushStatusKey(t?`push.statusRequesting`:`push.statusUpdating`);try{if(t){let e=await n;if(this.isUnmounted)return;if(e!==`granted`){this.pushState=!1,this.setPushStatusKey(e===`denied`?`push.statusBlocked`:`push.statusDismissed`);return}}let e=await this.ensurePushConfigLoaded();if(this.isUnmounted)return;if(!e)throw Error(this.tw(`push.statusNotConfigured`));if(t){let{msgMod:e,messaging:t}=await this.ensureFirebaseMessaging();if(this.isUnmounted)return;let n=await this.ensureServiceWorker();if(this.isUnmounted)return;this.attachForegroundListener(e,t);let r=await e.getToken(t,{vapidKey:this.pushConfig.vapidKey,serviceWorkerRegistration:n});if(this.isUnmounted)return;if(!r)throw Error(this.tw(`push.statusRegisterFailed`));if(await this.syncTokenWithServer(r,`POST`),this.isUnmounted)return;F(this.basePath,r,this.user?.email||``),this.currentToken=r,this.pushState=!0,this.setPushStatusKey(`push.statusSubscribed`),this.send({topic:`push_subscribed`,payload:{subscribed:!0}})}else{if(await this.unregisterCurrentBrowserPush(),this.isUnmounted)return;this.pushState=!1,this.setPushStatusKey(`push.statusUnsubscribed`),this.send({topic:`push_unsubscribed`,payload:{subscribed:!1}})}}catch(e){if(this.isUnmounted)return;this.pushState=!t,this.setPushStatusError(e,`push.statusUpdateFailed`)}finally{this.isUnmounted||(this.pushLoading=!1,this.pushEnabled=!0)}},attachSessionRecoveryListeners(){this._sessionRecoveryListenersAttached||(this._sessionRecoveryListenersAttached=!0,typeof document<`u`&&typeof document.addEventListener==`function`&&(this._onVisibilityChange=()=>{document.visibilityState===`visible`&&this.recoverSessionIfNeeded(`visibility`)},document.addEventListener(`visibilitychange`,this._onVisibilityChange)),typeof window<`u`&&typeof window.addEventListener==`function`&&(this._onOnline=()=>{this.recoverSessionIfNeeded(`online`)},window.addEventListener(`online`,this._onOnline)),typeof this.$socket?.on==`function`&&(this._onSocketConnectError=()=>{this.recoverSessionIfNeeded(`socket_error`)},this.$socket.on(`connect_error`,this._onSocketConnectError)))},detachSessionRecoveryListeners(){this._sessionRecoveryListenersAttached&&(this._sessionRecoveryListenersAttached=!1,this._onVisibilityChange&&typeof document<`u`&&(document.removeEventListener?.(`visibilitychange`,this._onVisibilityChange),this._onVisibilityChange=null),this._onOnline&&typeof window<`u`&&(window.removeEventListener?.(`online`,this._onOnline),this._onOnline=null),this._onSocketConnectError&&=(typeof this.$socket?.off==`function`?this.$socket.off(`connect_error`,this._onSocketConnectError):typeof this.$socket?.removeListener==`function`&&this.$socket.removeListener(`connect_error`,this._onSocketConnectError),null))},async recoverSessionIfNeeded(e){if(this.isUnmounted||this.local||this.signingOut||!this.edgeRefreshUrl||e===`visibility`&&typeof document<`u`&&document.visibilityState!==`visible`)return`skipped`;if(!E){if(Date.now()-D<C)return`cooldown`;D=Date.now();let e=this.basePath,t=this.edgeRefreshUrl;E=(async()=>{try{let n=await fetch(`${e}/_nrc/me`,{credentials:`same-origin`,cache:`no-store`,headers:{Accept:`application/json`,"X-Requested-With":`XMLHttpRequest`}});if(n.ok){try{let t=await n.json();t&&typeof t==`object`&&w.set(e,{fetchedAt:Date.now(),data:t})}catch{}return`valid`}if(n.status!==401)return`transient_error`;let r=await fetch(t,{method:`POST`,credentials:`include`,cache:`no-store`});return r.ok?(w.delete(e),`refreshed`):r.status===401?`unauthenticated`:`transient_error`}catch{return`transient_error`}finally{E=null}})()}let t=await E;if(this.isUnmounted||this.signingOut)return t;if(t===`valid`||t===`refreshed`){if(this.$socket?.disconnected&&typeof this.$socket.connect==`function`)try{this.$socket.connect()}catch{}t===`refreshed`&&this.loadProfile()}else if(t===`unauthenticated`){if(O)return t;O=!0,this.signingOut=!0,w.clear(),T.clear();try{this.$socket?.disconnect?.()}catch{}let e=await this.clearEdgeSession().catch(()=>null),n=typeof window<`u`?window.location.origin:``;this.navigateTo(e||`${n}${this.basePath}`)}return t},navigateTo(e){typeof window<`u`&&window.location&&e&&(typeof window.location.replace==`function`?window.location.replace(e):window.location.assign(e))},async clearPortalSession(){if(!this.signOutSessionUrl)return!1;try{return!!(await fetch(this.signOutSessionUrl,{method:`DELETE`,credentials:`include`,cache:`no-store`}))?.ok}catch{return!1}},async clearEdgeSession(){try{let e=await fetch(`${this.basePath}/_nrc/signout`,{method:`POST`,credentials:`same-origin`,cache:`no-store`});if(!e?.ok)return null;let t=e.headers?.get?.(`content-type`)||``;if(t&&!t.toLowerCase().includes(`application/json`))return null;let n=await e.json().catch(()=>null);if(n?.ok===!0&&typeof n.signedOutUrl==`string`&&n.signedOutUrl.startsWith(`/`)&&!/^\/[\\/]/.test(n.signedOutUrl)){let e=typeof window<`u`&&window.location?.origin?window.location.origin:`https://localhost`;try{if(new URL(n.signedOutUrl,e).origin===e)return n.signedOutUrl}catch{}}return null}catch{return null}},async onSignOutClick(e){if(e&&typeof e.preventDefault==`function`&&e.preventDefault(),!this.signOutHref||this.signingOut)return;this.signingOut=!0,k();let t=!1,n=null;try{(this.pushState||this.currentToken)&&await Promise.race([this.unregisterCurrentBrowserPush().catch(()=>{}),new Promise(e=>setTimeout(e,x))]);let e=(e,t)=>{let n;return Promise.race([e.finally(()=>clearTimeout(n)),new Promise(e=>{n=setTimeout(()=>e(t),S)})])};[t,n]=await Promise.all([e(this.clearPortalSession(),!1),e(this.clearEdgeSession(),null)])}finally{try{this.$socket?.disconnect?.()}catch{}let e=typeof window<`u`?window.location.origin:``;t&&n?this.navigateTo(n):t?this.navigateTo(`${e}${this.basePath}`):this.navigateTo(this.signOutHref)}},renderAvatar(e){let n=(0,t.resolveComponent)(`v-avatar`),r=(0,t.resolveComponent)(`v-icon`);return(0,t.h)(n,{size:e,color:`primary`},()=>this.loading?(0,t.h)(`span`,{class:`nrc-profile-initials`},``):this.showPhoto?(0,t.h)(`img`,{src:this.user.photoUrl,alt:``,referrerpolicy:`no-referrer`,onError:()=>{this.imgFailed=!0},style:`width:100%;height:100%;object-fit:cover`}):this.initials?(0,t.h)(`span`,{class:`nrc-profile-initials`},this.initials):(0,t.h)(r,{icon:`mdi-account`}))},renderIdentityDetails(){let e=(0,t.resolveComponent)(`v-chip`),n=[(0,t.h)(`div`,{class:`nrc-profile-name`},this.displayName)];this.props.showRole!==!1&&this.user?.role&&!this.local&&n.push((0,t.h)(e,{size:`x-small`,variant:`tonal`,color:`primary`,label:!0,class:`nrc-profile-role`},()=>this.roleLabel));let r=[(0,t.h)(`div`,{class:`nrc-profile-name-row`},n)];return this.props.showEmail!==!1&&this.user?.email&&r.push((0,t.h)(`div`,{class:`nrc-profile-email`},this.user.email)),this.loadError?r.push((0,t.h)(`div`,{class:`nrc-profile-local`},this.tw(`account.loadError`))):this.local&&!this.user&&r.push((0,t.h)(`div`,{class:`nrc-profile-local`},this.tw(`account.directConnection`))),r},renderPushSwitch(){if(!this.showPushSection)return null;let e=(0,t.resolveComponent)(`v-icon`),n=!this.pushEnabled||!this.pushSupported||this.pushLoading||this.state?.enabled===!1,r=[(0,t.h)(`span`,{class:`nrc-profile-push-label`},this.pushLabel)];this.displayedPushStatus&&r.push((0,t.h)(`span`,{class:`nrc-profile-push-status`},this.displayedPushStatus));let i=[`nrc-profile-push-btn`,this.pushState?`nrc-profile-push-btn--on`:``,this.pushBlocked?`nrc-profile-push-btn--blocked`:``].filter(Boolean);return(0,t.h)(`div`,{class:`nrc-profile-push`},[(0,t.h)(`button`,{type:`button`,role:`switch`,"aria-checked":String(this.pushState),"aria-busy":String(this.pushLoading),"aria-label":`${this.pushLabel}: ${this.pushPillText}`,disabled:n,class:i,onClick:()=>{if(n)return;let e=!this.pushState;this.pushState=e,this.onPushToggle(e)}},[(0,t.h)(`span`,{class:`nrc-profile-bell-badge`,"aria-hidden":`true`},[(0,t.h)(e,{icon:this.pushBellIcon,size:18})]),(0,t.h)(`span`,{class:`nrc-profile-push-copy`},r),(0,t.h)(`span`,{class:`nrc-profile-push-pill`},[this.pushLoading?(0,t.h)(`span`,{class:`nrc-profile-spinner`,"aria-hidden":`true`}):this.pushPillText])])])},renderSignOutButton(e=!1){if(!this.signOutHref)return null;let n=(0,t.resolveComponent)(`v-btn`);return(0,t.h)(n,{type:`button`,variant:e?`text`:`tonal`,size:`small`,block:e,rounded:`lg`,prependIcon:`mdi-logout`,disabled:this.signingOut,loading:this.signingOut,class:`nrc-profile-signout`,onClick:e=>this.onSignOutClick(e)},()=>this.tw(`account.buttons.signOut`))}},render(){if(this.state?.visible===!1)return null;if(this.props.placement===`appbar`){if(!this.teleportReady)return null;let e=(0,t.resolveComponent)(`v-menu`),n=(0,t.resolveComponent)(`v-btn`),r=(0,t.resolveComponent)(`v-card`),i=[(0,t.h)(`div`,{class:`nrc-profile-header`},[this.renderAvatar(44),(0,t.h)(`div`,{class:`nrc-profile-text`},this.loading?[]:this.renderIdentityDetails())])];if(!this.loading){let e=this.renderPushSwitch();e&&(i.push((0,t.h)(`div`,{class:`nrc-profile-divider`})),i.push((0,t.h)(`div`,{class:`nrc-profile-actions`},[e])));let n=this.renderSignOutButton(!0);n&&(i.push((0,t.h)(`div`,{class:`nrc-profile-divider`})),i.push((0,t.h)(`div`,{class:`nrc-profile-signout-row`},[n])))}let a=(0,t.h)(e,{location:`bottom end`,offset:8,closeOnContentClick:!1,"onUpdate:modelValue":e=>{e&&this.ensurePushReadyForMenu()}},{activator:({props:e})=>(0,t.h)(n,{...e,icon:!0,variant:`text`,"aria-label":this.tw(`account.triggerAria`,{name:this.displayName}),class:`nrc-profile-trigger`},()=>this.renderAvatar(32)),default:()=>(0,t.h)(r,{width:280,rounded:`lg`,elevation:6,class:`nrc-profile-menu nrc-profile-menu-card`},()=>(0,t.h)(`div`,{class:`nrc-profile nrc-profile--menu`},i))});return(0,t.h)(t.Teleport,{to:`#app-bar-actions`},[a])}let e=[(0,t.h)(`div`,{class:`nrc-profile-header`},[this.renderAvatar(40),(0,t.h)(`div`,{class:`nrc-profile-text`},this.loading?[]:this.renderIdentityDetails())])];if(!this.loading){let t=this.renderPushSwitch();t&&e.push(t);let n=this.renderSignOutButton(!1);n&&e.push(n)}return(0,t.h)(`div`,{class:`nrc-profile nrc-profile--group`},e)}}});