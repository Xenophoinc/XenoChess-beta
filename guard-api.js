/* XENO GUARD: the few Supabase requests the game and the dashboard need. No third-party library. */
const GuardAPI=(()=>{
  // returns "" when the settings are usable, otherwise why not
  function problem(c){
    if(!c||!c.url||!c.key)return "not set up";
    if(!/^https:\/\/[^\s\/]+\/?$/.test(c.url)&&!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(c.url))return "the project address must start with https://";
    let secret=/^sb_secret_/.test(c.key);
    try{secret=secret||JSON.parse(atob(c.key.split(".")[1].replace(/-/g,"+").replace(/_/g,"/"))).role==="service_role"}catch(e){}
    return secret?"a SECRET key was put in the page. Remove it and rotate it in Supabase, then use the publishable key":"";
  }
  function create(config,load,save){   // load/save keep the sign-in session
    const base=config.url.replace(/\/$/,"");
    async function raw(path,body,token,method){
      const res=await fetch(base+path,{method:method||(body===undefined?"GET":"POST"),headers:{apikey:config.key,"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},
        body:body===undefined?undefined:JSON.stringify(body),credentials:"omit",referrerPolicy:"no-referrer"});
      const text=await res.text();let data=null;try{data=text?JSON.parse(text):null}catch(e){}
      if(!res.ok){const error=Error((data&&(data.message||data.msg||data.error_description))||"request failed ("+res.status+")");error.status=res.status;throw error}
      return data;
    }
    const keep=d=>{const s={access:d.access_token,refresh:d.refresh_token,expires:Date.now()+(d.expires_in||3600)*1000,user:d.user&&d.user.id};save(s);return s};
    async function session(){
      let s=load();
      if(!s)throw Object.assign(Error("sign-in required"),{status:401});
      if(Date.now()>s.expires-60000)s=keep(await raw("/auth/v1/token?grant_type=refresh_token",{refresh_token:s.refresh}));
      return s;
    }
    return {
      signInAnonymously:async()=>load()?session():keep(await raw("/auth/v1/signup",{})),
      signInPassword:async(email,password)=>keep(await raw("/auth/v1/token?grant_type=password",{email,password})),
      signOut:async()=>{const s=load();save(null);if(s)await raw("/auth/v1/logout?scope=local",{},s.access).catch(()=>{})},
      rpc:async(name,args={})=>raw("/rest/v1/rpc/"+name,args,(await session()).access),
      select:async(table,query)=>raw("/rest/v1/"+table+"?"+query,undefined,(await session()).access),
      get signedIn(){return !!load()}
    };
  }
  return {problem,create};
})();
if(typeof module!=="undefined")module.exports=GuardAPI;
