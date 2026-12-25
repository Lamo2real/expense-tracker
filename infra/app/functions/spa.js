// App routes such as /costs have no file extension: serve the app shell for them.
function handler(event) {
  const request = event.request;
  if (!request.uri.split("/").pop().includes(".")) request.uri = "/index.html";
  return request;
}
