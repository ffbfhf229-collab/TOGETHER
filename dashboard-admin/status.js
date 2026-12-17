document.getElementById('status').textContent=new URLSearchParams(location.search).get('message')||'Starting the dashboard…';
const act=async fn=>{try{const result=await fn();document.getElementById('error').textContent=result?.error||'';}catch{document.getElementById('error').textContent='The connection could not be changed. Retry or reopen the application.';}};
document.getElementById('retry').onclick=()=>act(()=>window.dashboardConnection.retry());
document.getElementById('choose').onclick=()=>act(()=>window.dashboardConnection.choose());
document.getElementById('remote').onclick=()=>act(()=>window.dashboardConnection.remote(document.getElementById('url').value));
document.getElementById('help').onclick=()=>act(()=>window.dashboardConnection.help());
