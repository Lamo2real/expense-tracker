// The Lambda URL needs its own Host, so pass the public host and the viewer's address on.
// Both are always overwritten: the viewer cannot set them.
function handler(event) {
  const request = event.request;
  request.headers["x-app-host"] = { value: request.headers.host.value };
  request.headers["x-app-ip"] = { value: event.viewer.ip };
  return request;
}
