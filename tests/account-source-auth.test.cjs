const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.join(__dirname,"..");
const source=fs.readFileSync(path.join(root,"discover.js"),"utf8");
const html=fs.readFileSync(path.join(root,"discover.html"),"utf8");
const backend=fs.readFileSync(path.join(root,"backend/src/main.rs"),"utf8");
const gateway=fs.readFileSync(path.join(root,"backend/src/gateway.rs"),"utf8");
const auth=fs.readFileSync(path.join(root,"backend/src/auth.rs"),"utf8");
test("movie and series source lookup no longer asks for manual API token",()=>{
 assert.doesNotMatch(html,/id="watch-token"|id="watch-remember"|id="watch-forget"/);
 assert.doesNotMatch(source,/getSavedToken|keepToken|forgetToken|sessionToken|STREAM_ACCESS_TOKEN/);
});
test("MovieBox session is obtained from shared Supabase client",()=>{
 assert.match(source,/import\("\.\/cloud-sync\.js"\)/);
 assert.match(source,/client\.auth\.getSession\(\)/);
 assert.match(source,/const token=await accountAccessToken\(attempt===1\)/);
 assert.match(source,/"Authorization":"Bearer "\+token/);
});
test("backend validates each stream listing against verified Supabase session",()=>{
 assert.match(backend,/state\.session_verifier\.verify\(&headers\)\.await/);
 assert.doesNotMatch(backend,/stream_access_token|STREAM_ACCESS_TOKEN/);
 assert.match(auth,/auth\/v1\/user/);
 assert.match(auth,/bearer_auth\(bearer\)/);
 assert.match(auth,/StatusCode::UNAUTHORIZED/);
});
test("HTTP gateway uses same verified account session",()=>{
 assert.match(gateway,/g\.verifier\.verify\(&headers\)\.await/);
 assert.doesNotMatch(gateway,/pub bearer: Option<String>|g\.bearer/);
});
test("source resolver stays disabled until server operator enables it",()=>{
 assert.match(backend,/ENABLE_STREAM_LOOKUP/);
 assert.match(backend,/if !state\.stream_lookup_enabled/);
});

test("401 recovery refreshes session once and preserves server errors",()=>{
 assert.match(source,/for\(let attempt=0;attempt<2;attempt\+\+\)/);
 assert.match(source,/if\(response.status===401&&attempt===0\)continue/);
 assert.match(source,/client\.auth\.refreshSession\(\)/);
 assert.match(source,/payload\.error\?\.message/);
});
