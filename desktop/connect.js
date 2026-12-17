document.getElementById('connection').addEventListener('submit', async event => {
  event.preventDefault();
  const button = document.getElementById('submit'), status = document.getElementById('status');
  button.disabled = true;
  status.textContent = 'Checking the server…';
  try {
    const result = await window.togetherConnection.connect(document.getElementById('address').value.trim());
    if (result?.error) status.textContent = result.error;
  } catch { status.textContent = 'The connection could not be completed. Please try again.'; }
  finally { button.disabled = false; }
});
