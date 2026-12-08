self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(
    fetch(event.request).catch(
      () => new Response('You are offline. Reopen CortexFlow when you have a connection.', {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      })
    )
  );
});
