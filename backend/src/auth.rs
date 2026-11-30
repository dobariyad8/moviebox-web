//! Validate a user's Supabase session against the Auth server on each protected
//! request. Never trust unverified browser-supplied JWT claims.
use std::time::Duration;
use axum::http::{header,HeaderMap,StatusCode};
use serde::Deserialize;

const SUPABASE_AUTH_URL:&str="https://nwbwlwfubsgjxroiqvum.supabase.co/auth/v1/user";
// Supabase publishable keys are public identifiers, not private credentials.
const PUBLISHABLE_KEY:&str="sb_publishable_Dpoh9Yxn56DPl3P2DcP58Q_Pu230qN5";

#[derive(Clone)]
pub struct SessionVerifier{client:reqwest::Client}
#[derive(Deserialize)]
struct AuthUser{id:String}
#[derive(Debug)]
pub enum VerifyError{Unauthenticated,Unavailable}
impl SessionVerifier{
 pub fn new()->Self{
  let client=reqwest::Client::builder()
   .timeout(Duration::from_secs(10))
   .redirect(reqwest::redirect::Policy::none())
   .build().expect("Supabase auth HTTP client");
  Self{client}
 }
 pub async fn verify(&self,headers:&HeaderMap)->Result<String,VerifyError>{
  let bearer=headers.get(header::AUTHORIZATION)
   .and_then(|v|v.to_str().ok())
   .and_then(|v|v.strip_prefix("Bearer "))
   .filter(|v|v.len()>=40&&v.len()<=8192&&!v.contains(char::is_whitespace))
   .ok_or(VerifyError::Unauthenticated)?;
  let response=self.client.get(SUPABASE_AUTH_URL)
   .header("apikey",PUBLISHABLE_KEY)
   .bearer_auth(bearer)
   .send().await.map_err(|_|VerifyError::Unavailable)?;
  if response.status()==StatusCode::UNAUTHORIZED||response.status()==StatusCode::FORBIDDEN {
   return Err(VerifyError::Unauthenticated)
  }
  if !response.status().is_success(){return Err(VerifyError::Unavailable)}
  let data=response.json::<AuthUser>().await.map_err(|_|VerifyError::Unavailable)?;
  if uuid::Uuid::parse_str(&data.id).is_err(){return Err(VerifyError::Unauthenticated)}
  Ok(data.id)
 }
}
impl VerifyError {
 pub fn status(&self)->StatusCode{
  match self {Self::Unauthenticated=>StatusCode::UNAUTHORIZED,Self::Unavailable=>StatusCode::BAD_GATEWAY}
 }
 pub fn message(&self)->&'static str{
  match self {Self::Unauthenticated=>"Sign in to MovieBox to access sources.",Self::Unavailable=>"Unable to verify session with Supabase. Try again shortly."}
 }
}
#[cfg(test)]
mod tests{
 use super::*;
 #[tokio::test]
 async fn missing_session_rejected(){
  let verifier=SessionVerifier::new();
  let result=verifier.verify(&HeaderMap::new()).await;
  assert!(matches!(result,Err(VerifyError::Unauthenticated)));
 }
}
