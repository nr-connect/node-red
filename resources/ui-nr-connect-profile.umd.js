(function(l,s){typeof exports=="object"&&typeof module<"u"?s(exports,require("vue")):typeof define=="function"&&define.amd?define(["exports","vue"],s):(l=typeof globalThis<"u"?globalThis:l||self,s(l["ui-nr-connect-profile"]={},l.Vue))})(this,(function(l,s){"use strict";const b="ui-nr-connect-profile-styles",w="13.3.0",y="nr-connect-push",p="Notifications blocked in browser settings — allow in site settings",u=new Map,c=new Map;let d=null,f=0,g=!1;function P(){u.clear(),c.clear(),d=null,f=0,g=!1}function _(){if(typeof document>"u"||document.getElementById(b))return;const e=document.createElement("style");e.id=b,e.textContent=`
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
`,document.head.appendChild(e)}function k(e,t){const i=typeof e=="string"?e.trim():"";if(i){const r=i.split(/\s+/).filter(Boolean);if(r.length===1)return r[0].charAt(0).toUpperCase();if(r.length>1)return(r[0].charAt(0)+r[r.length-1].charAt(0)).toUpperCase()}const n=typeof t=="string"?t.trim():"";return n?n.charAt(0).toUpperCase():""}function O(){if(typeof Notification>"u"||typeof Notification.requestPermission!="function")return Promise.resolve("denied");try{let e=!1,t;const i=new Promise(r=>{t=o=>{e||(e=!0,r(o||Notification.permission||"default"))}}),n=Notification.requestPermission(r=>{t(r)});return n&&typeof n.then=="function"&&n.then(r=>t(r),()=>t(Notification.permission==="granted"?"granted":"denied")),i}catch{return Promise.resolve("denied")}}function m(e){return`nrc_push_sync_v1:${typeof window<"u"?window.location.origin:""}${e}`}function C(e){try{if(typeof localStorage>"u")return null;const t=localStorage.getItem(m(e));if(!t)return null;const i=JSON.parse(t);if(i&&typeof i.token=="string"&&typeof i.syncedAt=="number")return i}catch{}return null}function S(e,t,i){try{if(typeof localStorage>"u")return;localStorage.setItem(m(e),JSON.stringify({token:t,email:i||"",syncedAt:Date.now()}))}catch{}}function v(e){try{if(typeof localStorage>"u")return;localStorage.removeItem(m(e))}catch{}}const E={name:"UINrConnectProfile",inject:{$socket:{default:null}},props:{id:{type:String,required:!0},props:{type:Object,default:()=>({})},state:{type:Object,default:()=>({enabled:!0,visible:!0})}},data(){return{loading:!0,user:null,local:!0,signOutBaseUrl:null,imgFailed:!1,basePath:"/dashboard",teleportReady:!1,loadError:!1,isUnmounted:!1,pushConfig:null,pushConfigLoaded:!1,pushConfigured:null,pushSupported:!0,pushState:!1,pushEnabled:!1,pushLoading:!1,pushStatus:"",currentToken:null,signingOut:!1}},computed:{displayName(){return this.loadError?"Profile unavailable":this.user?.name||this.user?.email||"Local access"},initials(){return k(this.user?.name,this.user?.email)},showPhoto(){return!!this.user?.photoUrl&&!this.imgFailed},signOutHref(){if(this.local||!this.signOutBaseUrl||this.props.showSignOut===!1)return null;const e=typeof window<"u"?window.location.origin:"";return`${this.signOutBaseUrl}?redirect=${encodeURIComponent(e+this.basePath)}`},signOutSessionUrl(){if(!this.signOutBaseUrl)return null;try{return new URL("/api/auth/session",this.signOutBaseUrl).href}catch{return null}},edgeRefreshUrl(){if(!this.signOutBaseUrl)return null;try{return new URL("/api/auth/edge-refresh",this.signOutBaseUrl).href}catch{return null}},roleLabel(){const e=this.user?.role;return typeof e!="string"||!e?"":e.charAt(0).toUpperCase()+e.slice(1)},pushFeatureEnabled(){return this.props.showPushToggle!==!1&&!this.loading&&!!this.user?.email},showPushSection(){return this.pushFeatureEnabled?this.pushSupported?this.pushConfigured===!0:!0:!1},pushLabel(){return this.props.pushLabel||"Push Notifications"},displayedPushStatus(){return this.props.showPushStatus!==!1?this.pushStatus:""},pushBlocked(){return!this.pushSupported||typeof Notification<"u"&&Notification.permission==="denied"?!0:this.pushStatus===p},pushBellIcon(){return this.pushBlocked?"mdi-bell-off-outline":this.pushState?"mdi-bell-ring":"mdi-bell-outline"},pushPillText(){return this.pushSupported?this.pushBlocked?"Blocked":this.pushState?"On":"Off":"N/A"}},async mounted(){if(_(),this.basePath=this.resolveBasePath(),this.props.placement==="appbar"){if(await s.nextTick(),this.isUnmounted)return;this.checkOrObserveAppBar()}await this.loadProfile(),!this.isUnmounted&&(!this.local&&this.edgeRefreshUrl&&this.attachSessionRecoveryListeners(),this.pushFeatureEnabled&&await this.initializePush())},unmounted(){this.isUnmounted=!0,this.detachSessionRecoveryListeners(),this._teleportTimer&&(clearTimeout(this._teleportTimer),this._teleportTimer=null),this._teleportObserver&&(this._teleportObserver.disconnect(),this._teleportObserver=null),typeof this._unsubscribeOnMessage=="function"&&(this._unsubscribeOnMessage(),this._unsubscribeOnMessage=null),this._permissionStatus&&(this._permissionStatus.onchange=null,this._permissionStatus=null)},methods:{resolveBasePath(){const e=this.$store?.state?.setup?.setup?.socketio?.path;if(typeof e=="string"&&e.includes("/socket.io")){const t=e.replace(/\/socket\.io.*$/,"");if(t)return t}return typeof window<"u"&&window.location.pathname.startsWith("/ui")?"/ui":"/dashboard"},send(e){this.$socket?.emit?.("widget-action",this.id,e)},checkOrObserveAppBar(){if(typeof document>"u")return;if(document.querySelector("#app-bar-actions")){this.teleportReady=!0;return}if(typeof MutationObserver>"u"||!document.body){console.warn("[NR Connect] #app-bar-actions not found; is the dashboard title bar hidden?");return}const e=new MutationObserver(()=>{this.isUnmounted||document.querySelector("#app-bar-actions")&&(this.teleportReady=!0,e.disconnect(),this._teleportObserver=null,this._teleportTimer&&(clearTimeout(this._teleportTimer),this._teleportTimer=null))});this._teleportObserver=e,e.observe(document.body,{childList:!0,subtree:!0}),this._teleportTimer=setTimeout(()=>{this._teleportTimer=null,this._teleportObserver===e&&(e.disconnect(),this._teleportObserver=null)},1e4),typeof this._teleportTimer.unref=="function"&&this._teleportTimer.unref()},async fetchProfileData(){const e=u.get(this.basePath);if(e&&Date.now()-e.fetchedAt<6e4)return e.data;if(c.has(this.basePath))return c.get(this.basePath);const t=(async()=>{const i=await fetch(`${this.basePath}/_nrc/me`,{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json","X-Requested-With":"XMLHttpRequest"}});if(!i.ok)throw new Error(`HTTP ${i.status}`);const n=await i.json();return u.set(this.basePath,{fetchedAt:Date.now(),data:n}),n})();c.set(this.basePath,t);try{return await t}finally{c.delete(this.basePath)}},async loadProfile(){try{const e=await this.fetchProfileData();if(this.isUnmounted)return;this.user=e?.user||null,this.local=!!(e?.local??!this.user),this.signOutBaseUrl=e?.signOutBaseUrl||null,this.imgFailed=!1,this.loadError=!1}catch{if(this.isUnmounted)return;this.loadError=!0,this.user=null,this.local=!0,this.signOutBaseUrl=null}finally{this.isUnmounted||(this.loading=!1)}},async loadFirebaseModules(){if(this._firebaseModules)return this._firebaseModules;const[e,t]=await Promise.all([import(`https://www.gstatic.com/firebasejs/${w}/firebase-app.js`),import(`https://www.gstatic.com/firebasejs/${w}/firebase-messaging.js`)]);return this._firebaseModules={appMod:e,msgMod:t},this._firebaseModules},async ensureFirebaseMessaging(){const{appMod:e,msgMod:t}=await this.loadFirebaseModules();if(!await t.isSupported())throw new Error("Push notifications are not supported in this browser");const r=e.getApps().find(o=>o.name===y)||e.initializeApp(this.pushConfig.firebaseConfig,y);return this._messaging||(this._messaging=t.getMessaging(r)),{msgMod:t,messaging:this._messaging}},getServiceWorkerScope(){return`${this.basePath}/nr-connect-push-scope`},async getExistingServiceWorkerRegistration(){if(this._swRegistration)return this._swRegistration;if(typeof navigator>"u"||!navigator.serviceWorker||typeof navigator.serviceWorker.getRegistration!="function")return null;try{const e=await navigator.serviceWorker.getRegistration(this.getServiceWorkerScope());if(e&&e.active)return this._swRegistration=e,e}catch{}return null},async ensureServiceWorker(){if(this._swRegistration)return this._swRegistration;const e=`${this.basePath}/nr-connect-push-sw.js`,t=this.getServiceWorkerScope(),i=await navigator.serviceWorker.register(e,{scope:t});return i.active||await new Promise((n,r)=>{const o=i.installing||i.waiting;if(!o){n();return}const a=setTimeout(()=>{r(new Error("Push notification setup timed out"))},1e4);o.addEventListener("statechange",()=>{o.state==="activated"?(clearTimeout(a),n()):o.state==="redundant"&&(clearTimeout(a),r(new Error("Push notification setup failed")))})}),this._swRegistration=i,i},async ensurePushConfigLoaded(){if(this.pushConfigLoaded)return this.pushConfigured===!0;try{const e=await fetch(`${this.basePath}/_fcm/config`,{credentials:"same-origin"}),t=await e.json();return this.isUnmounted?!1:(this.pushConfigLoaded=!0,!e.ok||!t?.configured||!t?.firebaseConfig||!t?.vapidKey?(this.pushConfigured=!1,this.pushConfig=null,!1):(this.pushConfig=t,this.pushConfigured=!0,!0))}catch{return this.isUnmounted||(this.pushConfigLoaded=!1,this.pushConfigured=!1,this.pushStatus="Unable to load push configuration"),!1}},async initializePush(){if(!(typeof window>"u")){if(!window.isSecureContext){this.pushSupported=!1,this.pushEnabled=!1,this.pushStatus="Push notifications require HTTPS";return}if(!("serviceWorker"in navigator)||!("PushManager"in window)||!("Notification"in window)){this.pushSupported=!1,this.pushEnabled=!1,this.pushStatus="Push notifications are not supported in this browser";return}if(this.pushSupported=!0,Notification.permission==="denied"){this.pushStatus=p,this.pushState=!1,this.pushEnabled=!0,this.watchPermissionChanges(),this.props.placement!=="appbar"&&await this.ensurePushConfigLoaded();return}if(Notification.permission==="granted"){const e=await this.getExistingServiceWorkerRegistration();if(this.isUnmounted)return;const t=e?await e.pushManager?.getSubscription?.().catch(()=>null):null;if(this.isUnmounted)return;if(t){const i=await this.ensurePushConfigLoaded();if(this.isUnmounted||!i)return;try{const{msgMod:n,messaging:r}=await this.ensureFirebaseMessaging();if(this.isUnmounted)return;if(this.attachForegroundListener(n,r),this.pushEnabled=!0,this.pushState=!0,this.pushStatus="Subscribed for push alerts",this.watchPermissionChanges(),this.props.autoSyncPush!==!1){const o=await n.getToken(r,{vapidKey:this.pushConfig.vapidKey,serviceWorkerRegistration:e});if(this.isUnmounted)return;if(o){this.currentToken=o;const a=C(this.basePath),h=this.user?.email||"";if(!(a&&a.token===o&&a.email===h&&Date.now()-a.syncedAt<432e5)){if(await this.syncTokenWithServer(o,"POST"),this.isUnmounted)return;S(this.basePath,o,h)}}}}catch(n){if(this.isUnmounted)return;this.pushState=!1,this.pushEnabled=!0,this.pushStatus=n?.message||"Push initialization failed"}return}}if(this.pushState=!1,this.pushStatus="Off — toggle to enable push alerts",this.props.placement!=="appbar"){const e=await this.ensurePushConfigLoaded();if(this.isUnmounted||!e)return;this.pushEnabled=!0,this.watchPermissionChanges()}}},async ensurePushReadyForMenu(){if(!(!this.pushFeatureEnabled||!this.pushSupported)&&!this.pushConfigLoaded){const e=await this.ensurePushConfigLoaded();if(this.isUnmounted||!e)return;this.pushEnabled=!0,this.pushStatus||(this.pushStatus=Notification.permission==="denied"?p:"Off — toggle to enable push alerts"),this.watchPermissionChanges()}},attachForegroundListener(e,t){this._unsubscribeOnMessage&&this._unsubscribeOnMessage(),this._unsubscribeOnMessage=e.onMessage(t,i=>{this.send({topic:"push",payload:i})})},async syncTokenWithServer(e,t){const i=await fetch(`${this.basePath}/_fcm/register`,{method:t,credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:e})}),n=await i.json().catch(()=>({}));if(!i.ok)throw new Error(n?.error||`Server returned HTTP ${i.status}`);return n},async watchPermissionChanges(){if(!(typeof navigator>"u"||!navigator.permissions||typeof navigator.permissions.query!="function"||this._permissionStatus))try{const e=await navigator.permissions.query({name:"notifications"});if(this.isUnmounted)return;this._permissionStatus=e,e.onchange=()=>{this.syncPermissionState()}}catch{}},syncPermissionState(){typeof Notification>"u"||(Notification.permission==="denied"?(this.pushState=!1,this.currentToken=null,v(this.basePath),this.pushStatus=p):this.pushState||(this.pushStatus="Off — toggle to enable push alerts"))},async unregisterCurrentBrowserPush(){let e=this.currentToken,t=null;this.pushConfig&&(this._messaging||e||Notification.permission==="granted")&&(t=await this.ensureFirebaseMessaging().catch(()=>null));const i=this._swRegistration||await this.getExistingServiceWorkerRegistration();if(!e&&t&&i&&Notification.permission==="granted"&&(e=await t.msgMod.getToken(t.messaging,{vapidKey:this.pushConfig.vapidKey,serviceWorkerRegistration:i}).catch(()=>null)),e&&await this.syncTokenWithServer(e,"DELETE").catch(()=>{}),t&&await t.msgMod.deleteToken(t.messaging).catch(()=>{}),i){const n=await i.pushManager?.getSubscription?.().catch(()=>null);n&&await n.unsubscribe().catch(()=>{})}v(this.basePath),this.currentToken=null},async onPushToggle(e){if(this.pushLoading)return;const t=!!e;let i=null;if(t){if(typeof Notification>"u"||typeof Notification.requestPermission!="function"){this.pushState=!1,this.pushStatus="Push notifications are not supported in this browser";return}i=O()}this.pushLoading=!0,this.pushEnabled=!1,this.pushStatus=t?"Requesting notification permission...":"Updating push subscription...";try{if(t){const r=await i;if(this.isUnmounted)return;if(r!=="granted"){this.pushState=!1,this.pushStatus=r==="denied"?p:"Permission prompt dismissed";return}}const n=await this.ensurePushConfigLoaded();if(this.isUnmounted)return;if(!n)throw new Error("Push notifications are not configured on the portal");if(t){const{msgMod:r,messaging:o}=await this.ensureFirebaseMessaging();if(this.isUnmounted)return;const a=await this.ensureServiceWorker();if(this.isUnmounted)return;this.attachForegroundListener(r,o);const h=await r.getToken(o,{vapidKey:this.pushConfig.vapidKey,serviceWorkerRegistration:a});if(this.isUnmounted)return;if(!h)throw new Error("Could not register this browser for push notifications");if(await this.syncTokenWithServer(h,"POST"),this.isUnmounted)return;S(this.basePath,h,this.user?.email||""),this.currentToken=h,this.pushState=!0,this.pushStatus="Subscribed for push alerts",this.send({topic:"push_subscribed",payload:{subscribed:!0}})}else{if(await this.unregisterCurrentBrowserPush(),this.isUnmounted)return;this.pushState=!1,this.pushStatus="Unsubscribed from push alerts",this.send({topic:"push_unsubscribed",payload:{subscribed:!1}})}}catch(n){if(this.isUnmounted)return;this.pushState=!t,this.pushStatus=n?.message||"Failed to update push subscription"}finally{this.isUnmounted||(this.pushLoading=!1,this.pushEnabled=!0)}},attachSessionRecoveryListeners(){this._sessionRecoveryListenersAttached||(this._sessionRecoveryListenersAttached=!0,typeof document<"u"&&typeof document.addEventListener=="function"&&(this._onVisibilityChange=()=>{document.visibilityState==="visible"&&this.recoverSessionIfNeeded("visibility")},document.addEventListener("visibilitychange",this._onVisibilityChange)),typeof window<"u"&&typeof window.addEventListener=="function"&&(this._onOnline=()=>{this.recoverSessionIfNeeded("online")},window.addEventListener("online",this._onOnline)),typeof this.$socket?.on=="function"&&(this._onSocketConnectError=()=>{this.recoverSessionIfNeeded("socket_error")},this.$socket.on("connect_error",this._onSocketConnectError)))},detachSessionRecoveryListeners(){this._sessionRecoveryListenersAttached&&(this._sessionRecoveryListenersAttached=!1,this._onVisibilityChange&&typeof document<"u"&&(document.removeEventListener?.("visibilitychange",this._onVisibilityChange),this._onVisibilityChange=null),this._onOnline&&typeof window<"u"&&(window.removeEventListener?.("online",this._onOnline),this._onOnline=null),this._onSocketConnectError&&(typeof this.$socket?.off=="function"?this.$socket.off("connect_error",this._onSocketConnectError):typeof this.$socket?.removeListener=="function"&&this.$socket.removeListener("connect_error",this._onSocketConnectError),this._onSocketConnectError=null))},async recoverSessionIfNeeded(e){if(this.isUnmounted||this.local||this.signingOut||!this.edgeRefreshUrl||e==="visibility"&&typeof document<"u"&&document.visibilityState!=="visible")return"skipped";if(!d){if(Date.now()-f<15e3)return"cooldown";f=Date.now();const i=this.basePath,n=this.edgeRefreshUrl;d=(async()=>{try{const r=await fetch(`${i}/_nrc/me`,{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json","X-Requested-With":"XMLHttpRequest"}});if(r.ok){try{const a=await r.json();a&&typeof a=="object"&&u.set(i,{fetchedAt:Date.now(),data:a})}catch{}return"valid"}if(r.status!==401)return"transient_error";const o=await fetch(n,{method:"POST",credentials:"include",cache:"no-store"});return o.ok?(u.delete(i),"refreshed"):o.status===401?"unauthenticated":"transient_error"}catch{return"transient_error"}finally{d=null}})()}const t=await d;if(this.isUnmounted||this.signingOut)return t;if(t==="valid"||t==="refreshed"){if(this.$socket?.disconnected&&typeof this.$socket.connect=="function")try{this.$socket.connect()}catch{}t==="refreshed"&&this.loadProfile()}else if(t==="unauthenticated"){if(g)return t;g=!0,this.signingOut=!0,u.clear(),c.clear();try{this.$socket?.disconnect?.()}catch{}const i=await this.clearEdgeSession().catch(()=>null),n=typeof window<"u"?window.location.origin:"";this.navigateTo(i||`${n}${this.basePath}`)}return t},navigateTo(e){typeof window>"u"||!window.location||!e||(typeof window.location.replace=="function"?window.location.replace(e):window.location.assign(e))},async clearPortalSession(){if(!this.signOutSessionUrl)return!1;try{return!!(await fetch(this.signOutSessionUrl,{method:"DELETE",credentials:"include",cache:"no-store"}))?.ok}catch{return!1}},async clearEdgeSession(){try{const e=await fetch(`${this.basePath}/_nrc/signout`,{method:"POST",credentials:"same-origin",cache:"no-store"});if(!e?.ok)return null;const t=e.headers?.get?.("content-type")||"";if(t&&!t.toLowerCase().includes("application/json"))return null;const i=await e.json().catch(()=>null);if(i?.ok===!0&&typeof i.signedOutUrl=="string"&&i.signedOutUrl.startsWith("/")&&!/^\/[\\/]/.test(i.signedOutUrl)){const n=typeof window<"u"&&window.location?.origin?window.location.origin:"https://localhost";try{if(new URL(i.signedOutUrl,n).origin===n)return i.signedOutUrl}catch{return null}}return null}catch{return null}},async onSignOutClick(e){if(e&&typeof e.preventDefault=="function"&&e.preventDefault(),!this.signOutHref||this.signingOut)return;this.signingOut=!0,P();let t=!1,i=null;try{(this.pushState||this.currentToken)&&await Promise.race([this.unregisterCurrentBrowserPush().catch(()=>{}),new Promise(r=>setTimeout(r,1500))]);const n=(r,o)=>{let a;return Promise.race([r.finally(()=>clearTimeout(a)),new Promise(h=>{a=setTimeout(()=>h(o),4e3)})])};[t,i]=await Promise.all([n(this.clearPortalSession(),!1),n(this.clearEdgeSession(),null)])}finally{try{this.$socket?.disconnect?.()}catch{}const n=typeof window<"u"?window.location.origin:"";t&&i?this.navigateTo(i):t?this.navigateTo(`${n}${this.basePath}`):this.navigateTo(this.signOutHref)}},renderAvatar(e){const t=s.resolveComponent("v-avatar"),i=s.resolveComponent("v-icon");return s.h(t,{size:e,color:"primary"},()=>this.loading?s.h("span",{class:"nrc-profile-initials"},""):this.showPhoto?s.h("img",{src:this.user.photoUrl,alt:"",referrerpolicy:"no-referrer",onError:()=>{this.imgFailed=!0},style:"width:100%;height:100%;object-fit:cover"}):this.initials?s.h("span",{class:"nrc-profile-initials"},this.initials):s.h(i,{icon:"mdi-account"}))},renderIdentityDetails(){const e=s.resolveComponent("v-chip"),t=[s.h("div",{class:"nrc-profile-name"},this.displayName)];this.props.showRole!==!1&&this.user?.role&&!this.local&&t.push(s.h(e,{size:"x-small",variant:"tonal",color:"primary",label:!0,class:"nrc-profile-role"},()=>this.roleLabel));const i=[s.h("div",{class:"nrc-profile-name-row"},t)];return this.props.showEmail!==!1&&this.user?.email&&i.push(s.h("div",{class:"nrc-profile-email"},this.user.email)),this.loadError?i.push(s.h("div",{class:"nrc-profile-local"},"Could not load account details")):this.local&&!this.user&&i.push(s.h("div",{class:"nrc-profile-local"},"Direct connection")),i},renderPushSwitch(){if(!this.showPushSection)return null;const e=s.resolveComponent("v-icon"),t=!this.pushEnabled||!this.pushSupported||this.pushLoading||this.state?.enabled===!1,i=[s.h("span",{class:"nrc-profile-push-label"},this.pushLabel)];this.displayedPushStatus&&i.push(s.h("span",{class:"nrc-profile-push-status"},this.displayedPushStatus));const n=["nrc-profile-push-btn",this.pushState?"nrc-profile-push-btn--on":"",this.pushBlocked?"nrc-profile-push-btn--blocked":""].filter(Boolean);return s.h("div",{class:"nrc-profile-push"},[s.h("button",{type:"button",role:"switch","aria-checked":String(this.pushState),"aria-busy":String(this.pushLoading),"aria-label":`${this.pushLabel}: ${this.pushPillText}`,disabled:t,class:n,onClick:()=>{if(t)return;const r=!this.pushState;this.pushState=r,this.onPushToggle(r)}},[s.h("span",{class:"nrc-profile-bell-badge","aria-hidden":"true"},[s.h(e,{icon:this.pushBellIcon,size:18})]),s.h("span",{class:"nrc-profile-push-copy"},i),s.h("span",{class:"nrc-profile-push-pill"},[this.pushLoading?s.h("span",{class:"nrc-profile-spinner","aria-hidden":"true"}):this.pushPillText])])])},renderSignOutButton(e=!1){if(!this.signOutHref)return null;const t=s.resolveComponent("v-btn");return s.h(t,{type:"button",variant:e?"text":"tonal",size:"small",block:e,rounded:"lg",prependIcon:"mdi-logout",disabled:this.signingOut,loading:this.signingOut,class:"nrc-profile-signout",onClick:i=>this.onSignOutClick(i)},()=>"Sign out")}},render(){if(this.state?.visible===!1)return null;if(this.props.placement==="appbar"){if(!this.teleportReady)return null;const t=s.resolveComponent("v-menu"),i=s.resolveComponent("v-btn"),n=s.resolveComponent("v-card"),r=[s.h("div",{class:"nrc-profile-header"},[this.renderAvatar(44),s.h("div",{class:"nrc-profile-text"},this.loading?[]:this.renderIdentityDetails())])];if(!this.loading){const a=this.renderPushSwitch();a&&(r.push(s.h("div",{class:"nrc-profile-divider"})),r.push(s.h("div",{class:"nrc-profile-actions"},[a])));const h=this.renderSignOutButton(!0);h&&(r.push(s.h("div",{class:"nrc-profile-divider"})),r.push(s.h("div",{class:"nrc-profile-signout-row"},[h])))}const o=s.h(t,{location:"bottom end",offset:8,closeOnContentClick:!1,"onUpdate:modelValue":a=>{a&&this.ensurePushReadyForMenu()}},{activator:({props:a})=>s.h(i,{...a,icon:!0,variant:"text","aria-label":`Account: ${this.displayName}`,class:"nrc-profile-trigger"},()=>this.renderAvatar(32)),default:()=>s.h(n,{width:280,rounded:"lg",elevation:6,class:"nrc-profile-menu nrc-profile-menu-card"},()=>s.h("div",{class:"nrc-profile nrc-profile--menu"},r))});return s.h(s.Teleport,{to:"#app-bar-actions"},[o])}const e=[s.h("div",{class:"nrc-profile-header"},[this.renderAvatar(40),s.h("div",{class:"nrc-profile-text"},this.loading?[]:this.renderIdentityDetails())])];if(!this.loading){const t=this.renderPushSwitch();t&&e.push(t);const i=this.renderSignOutButton(!1);i&&e.push(i)}return s.h("div",{class:"nrc-profile nrc-profile--group"},e)}};l.UINrConnectProfile=E,Object.defineProperty(l,Symbol.toStringTag,{value:"Module"})}));
