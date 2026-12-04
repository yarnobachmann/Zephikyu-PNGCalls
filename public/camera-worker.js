// Keeps time for the camera and turns its pictures into JPEG files. Hidden or minimised
// windows slow down page timers and image encoding, but not this background worker.
let timer;
let canvas;
onmessage = async (event) => {
  if (event.data.interval !== undefined) {
    clearInterval(timer);
    if (event.data.interval > 0) timer = setInterval(() => postMessage({ tick: true }), event.data.interval);
    return;
  }
  const picture = event.data.picture;
  let blob = null;
  try {
    canvas ||= new OffscreenCanvas(picture.width, picture.height);
    canvas.getContext("2d").drawImage(picture, 0, 0);
    blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.68 });
  } finally {
    picture.close();
    postMessage({ blob });
  }
};
