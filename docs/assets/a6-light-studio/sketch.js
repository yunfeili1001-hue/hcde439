
// Keep references to the controls in one place.
const ui = Object.fromEntries(['connect','status','power','brightness','percent','led','pwm','button-state','pot','lamp'].map(id => [id, document.getElementById(id)]));
// Store the most recently confirmed hardware state.
let state = {button:0, pot:0, ledOn:0, brightness:0};
// Track the active connection and its stream locks.
let session = null;
// Prevent overlapping connect and disconnect operations.
let busy = false;
// Avoid replacing the slider thumb while the user is dragging it.
let dragging = false;
// Remember when valid telemetry last arrived.
let lastData = 0;
// Track whether hardware controls can safely send commands.
let ready = false;
// Hold the latest slider command so rapid input is coalesced.
let pendingBrightness = null;
// Track the short slider throttle timer.
let sliderTimer = null;
// Size the p5 canvas from its responsive container.
function setup(){
  // Create the canvas inside the lamp panel.
  const canvas = createCanvas(ui.lamp.clientWidth, ui.lamp.clientHeight);
  // Attach p5's canvas to the intended container.
  canvas.parent('lamp');
  // Use a modest frame rate for a simple light visualization.
  frameRate(30);
  // Resize whenever the panel changes dimensions.
  new ResizeObserver(() => resizeCanvas(ui.lamp.clientWidth, ui.lamp.clientHeight)).observe(ui.lamp);
}
// Render the virtual bulb continuously from confirmed Arduino state.
function draw(){
  // Clear the previous frame.
  background('#121b21');
  // Normalize geometry for both narrow and wide layouts.
  const unit = Math.min(width / 460, height / 380);
  // Calculate emitted intensity only when live data confirms power is on.
  const intensity = ready && state.ledOn ? state.brightness / 255 : 0;
  // Center the illustration in the panel.
  translate(width/2, height/2 - 20*unit);
  // Remove outlines from the soft background glow.
  noStroke();
  // Draw layered translucent circles for the light halo.
  for(let radius=170; radius>55; radius-=5){fill(255,194,73, intensity*5); circle(0,0,radius*2*unit);}
  // Outline the bulb body.
  stroke(intensity ? '#f6c766' : '#66808b');
  // Scale the bulb outline consistently.
  strokeWeight(3*unit);
  // Fill the bulb according to actual emitted brightness.
  fill(lerpColor(color('#25343e'),color('#ffe2a0'),intensity));
  // Draw the glass envelope.
  circle(0,-16*unit,116*unit);
  // Draw the neck of the bulb.
  rect(-25*unit,32*unit,50*unit,30*unit,8*unit);
  // Draw the metal socket.
  fill('#617782');
  // Use a subtle socket outline.
  stroke('#a5b6bd');
  // Draw a rounded socket base.
  rect(-25*unit,62*unit,50*unit,30*unit,6*unit);
  // Add socket ridges.
  for(let y=68;y<90;y+=8){line(-21*unit,y*unit,21*unit,y*unit);}
  // Style the status caption.
  noStroke(); fill('#c2d2d8'); textAlign(CENTER,CENTER); textSize(15*unit);
  // Display the confirmed emitted-light state.
  text(!ready ? 'AWAITING CONNECTION' : intensity ? 'LIGHT IS ON' : 'LIGHT IS OFF',0,132*unit);
}
// Enable controls only while receiving valid hardware state.
function setReady(value){ready=value;ui.power.disabled=!value;ui.brightness.disabled=!value;}
// Render telemetry without issuing any outgoing commands.
function render(){
  // Reflect the confirmed power state for assistive technology.
  ui.power.setAttribute('aria-checked',String(Boolean(state.ledOn)));
  // Label the switch with its confirmed state.
  ui.power.textContent=state.ledOn?'ON':'OFF';
  // Preserve a slider gesture until the user releases the thumb.
  if(!dragging){ui.brightness.value=state.brightness;ui.percent.textContent=Math.round(state.brightness/255*100)+'%';}
  // Show the LED power flag independently of PWM intensity.
  ui.led.textContent=state.ledOn?'ON':'OFF';
  // Show the exact PWM value.
  ui.pwm.textContent=state.brightness+' / 255';
  // Show the physical button's active-high pressed state.
  ui['button-state'].textContent=state.button?'Pressed':'Released';
  // Show the raw analog potentiometer value.
  ui.pot.textContent=state.pot+' / 1023';
  // Describe the visual bulb for screen readers.
  ui.lamp.setAttribute('aria-label',`Virtual bulb: ${state.ledOn?'on':'off'}, brightness ${state.brightness} of 255`);
}
// Accept only complete, valid four-integer firmware records.
function parseLine(line){
  // Ignore boot messages, empty lines, and malformed records.
  if(!/^\s*[01]\s*,\s*\d+\s*,\s*[01]\s*,\s*\d+\s*$/.test(line))return false;
  // Convert each CSV field into an integer.
  const [button,pot,ledOn,brightness]=line.split(',').map(Number);
  // Reject out-of-range analog and PWM values.
  if(pot>1023||brightness>255)return false;
  // Replace the confirmed state atomically.
  state={button,pot,ledOn,brightness};
  // Record data freshness for the connection watchdog.
  lastData=Date.now();
  // Enable the UI after the board has responded.
  setReady(true);
  // Announce the live serial connection.
  ui.status.textContent='Connected · Receiving Arduino data at 9600 baud';
  // Synchronize all controls with the board.
  render();
  // Report success for validation.
  return true;
}
// Read arbitrary serial chunks and reconstruct newline-delimited records.
async function readSerial(active){
  // Decode UTF-8 incrementally across serial chunks.
  const decoder=new TextDecoder();
  // Preserve incomplete records between reads.
  let buffer='';
  // Keep a useful message when a cable is unplugged or reading fails.
  let reason='Disconnected · Connect your Arduino to begin.';
  // Attempt the serial operation and handle failures below.
  try{
    // Continue until the session is intentionally stopped.
    while(!active.closing){
      // Wait for the next bytes from the board.
      const {value,done}=await active.reader.read();
      // Stop cleanly when the serial stream closes.
      if(done)break;
      // Append decoded bytes without dropping partial characters.
      buffer+=decoder.decode(value,{stream:true});
      // Extract each complete line while retaining its unfinished tail.
      let end;
      // Handle multiple records in a single USB packet.
      while((end=buffer.indexOf('\n'))>=0){parseLine(buffer.slice(0,end).trim());buffer=buffer.slice(end+1);}
      // Limit memory if a device sends data without newline delimiters.
      if(buffer.length>4096)buffer='';
    }
  // Handle an error from the preceding serial operation.
  }catch(error){
    // Show unexpected read failures but suppress deliberate cancellation.
    if(!active.closing)reason='Connection lost · '+error.message;
  // Release resources or restore controls regardless of the outcome.
  }finally{
    // Release the reader before closing the serial port.
    active.reader.releaseLock();
    // Close remaining resources even after unexpected disconnection.
    await cleanup(active,reason);
  }
}
// Release one connection's resources exactly once.
async function cleanup(active,message){
  // Share cleanup work between read failures and manual disconnects.
  if(active.cleanup)return active.cleanup;
  // Mark the session closed before waiting on outstanding writes.
  active.closing=true;
  // Store the cleanup promise to prevent duplicate release operations.
  active.cleanup=(async()=>{
    // Discard unsent slider gestures on disconnect.
    clearTimeout(sliderTimer);pendingBrightness=null;
    // Wait for already queued serial writes to settle.
    await active.queue.catch(()=>{});
    // Release the output stream lock.
    active.writer.releaseLock();
    // Attempt to close the physical serial port.
    try{await active.port.close();}catch(error){console.debug('Port already closed',error);}
    // Clear the UI only when this is still the current session.
    if(session===active){session=null;setReady(false);ui.connect.textContent='Connect Arduino';ui.status.textContent=message;ui.lamp.setAttribute('aria-label','Virtual bulb: disconnected');}
  // Start the asynchronous cleanup immediately.
  })();
  // Allow callers to await completion.
  return active.cleanup;
}
// Queue commands so concurrent slider and power actions cannot interleave bytes.
function send(command){
  // Capture the current session before asynchronous work begins.
  const active=session;
  // Ignore commands without a healthy, live connection.
  if(!active||active.closing||!ready)return;
  // Add exactly one newline as required by the firmware parser.
  active.queue=active.queue.then(()=>active.closing?undefined:active.writer.write(new TextEncoder().encode(command+'\n')));
  // Stop a failed connection and let the read loop finish cleanup.
  active.queue.catch(error=>{ui.status.textContent='Serial write failed · '+error.message;setReady(false);active.closing=true;active.reader.cancel().catch(()=>{});});
}
// Connect or disconnect only in response to the user's button click.
ui.connect.addEventListener('click',async()=>{
  // Ignore duplicate clicks while the operation is pending.
  if(busy)return;
  // Disable the connection button until the operation finishes.
  busy=true;ui.connect.disabled=true;
  // Keep a port reference for failed-open cleanup.
  let port;
  // Attempt the serial operation and handle failures below.
  try{
    // Cancel the reader to release a currently open connection.
    if(session){const active=session;active.closing=true;await active.reader.cancel();await active.readTask;return;}
    // Open the browser's native serial-port chooser.
    port=await navigator.serial.requestPort();
    // Match the already-tested Arduino firmware baud rate.
    await port.open({baudRate:9600});
    // Acquire one input reader and one output writer for this session.
    const active={port,reader:port.readable.getReader(),writer:port.writable.getWriter(),queue:Promise.resolve(),closing:false};
    // Remember the active connection for UI events.
    session=active;lastData=Date.now();
    // Let the user disconnect while the Arduino resets after opening USB.
    ui.connect.textContent='Disconnect';
    // Wait for the first valid firmware record before enabling controls.
    ui.status.textContent='Connected · Waiting for Arduino data…';
    // Run the serial reader in the background.
    active.readTask=readSerial(active);
  // Handle an error from the preceding serial operation.
  }catch(error){
    // Close a partially opened port when connection setup fails.
    if(port&&!session){try{await port.close();}catch{}}
    // Distinguish a dismissed chooser from a real connection error.
    ui.status.textContent=error.name==='NotFoundError'?'No port selected · Click Connect Arduino to try again.':'Unable to connect · '+error.message;
  // Release resources or restore controls regardless of the outcome.
  }finally{
    // Restore the connection button after success or failure.
    busy=false;ui.connect.disabled=false;
  }
// Finish registering this event handler.
});
// Send explicit power commands based on confirmed Arduino state.
ui.power.addEventListener('click',()=>send(state.ledOn?'OFF':'ON'));
// Mark the beginning of a pointer-driven slider gesture.
ui.brightness.addEventListener('pointerdown',()=>{dragging=true;});
// Release the gesture even when the pointer leaves the slider.
window.addEventListener('pointerup',()=>{dragging=false;});
// Release cancelled touch gestures as well.
window.addEventListener('pointercancel',()=>{dragging=false;});
// Send the newest brightness value at most every 50 milliseconds.
ui.brightness.addEventListener('input',()=>{
  // Read a bounded integer from the native range input.
  pendingBrightness=Math.max(0,Math.min(255,Math.round(Number(ui.brightness.value))));
  // Give immediate visual feedback while waiting for hardware confirmation.
  ui.percent.textContent=Math.round(pendingBrightness/255*100)+'%';
  // Schedule one coalesced command instead of a write for every pixel moved.
  if(!sliderTimer)sliderTimer=setTimeout(()=>{sliderTimer=null;if(pendingBrightness!==null){send('B:'+pendingBrightness);pendingBrightness=null;}},50);
// Finish registering this event handler.
});
// Flush the final slider value for both keyboard and pointer input.
ui.brightness.addEventListener('change',()=>{dragging=false;clearTimeout(sliderTimer);sliderTimer=null;pendingBrightness=null;send('B:'+ui.brightness.value);});
// Detect a silent board rather than presenting stale values as live data.
setInterval(()=>{if(session&&!session.closing&&Date.now()-lastData>4000){setReady(false);ui.status.textContent='Connected · No recent data. Check the firmware and 9600 baud setting.';}},1000);
// Explain unsupported browser contexts before the user tries to connect.
if(!('serial' in navigator)||!window.isSecureContext){ui.connect.disabled=true;ui.status.textContent='Web Serial unavailable · Open in desktop Chrome or Edge using localhost or HTTPS.';}
