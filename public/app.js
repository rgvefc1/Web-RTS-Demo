const $ = (s) => document.querySelector(s);
const log = (m) => { $('#log').textContent += m + '\n'; };

const wsProto = location.protocol === 'https:' ? 'wss' : 'ws';
const ws = new WebSocket(`${wsProto}://${location.host}/ws`);
ws.addEventListener('open', () => log('[ws] open'));
ws.addEventListener('message', (ev) => onSignal(JSON.parse(ev.data)));

let pc, localStream, dataChannel;
let joined = false;
let ready = false;

// STUN (필수). 필요시 TURN 추가
const rtcConfig = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
};

$('#btnJoin').onclick = async () => {
  if (joined) return;
  const room = $('#room').value.trim() || 'test-room';

  try {
    // 1) 시그널링 먼저(미디어 실패 여부와 무관하게 join)
    ws.send(JSON.stringify({ type: 'join', room }));
    joined = true;
    log('[join] sent (media pending)');
    $('#btnCall').disabled = false;

    // 2) 미디어 시도 (실패해도 계속 진행)
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      $('#localVideo').srcObject = localStream;
      log('[media] acquired');
    } catch (e) {
      log('[media] getUserMedia failed: ' + e.name + ' - ' + e.message);
      // 필요시 video-only로 재시도:
      // localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      // if (localStream) { $('#localVideo').srcObject = localStream; log('[media] video-only'); }
    }

    // 3) Peer 준비
    createPeer();
    if (localStream) localStream.getTracks().forEach(t => pc.addTrack(t, localStream));
  } catch (e) {
    log('[join] error: ' + e.message);
  }
};

$('#btnCall').onclick = async () => {
  if (!pc) createPeer();
  // 발신 측 데이터채널
  dataChannel = pc.createDataChannel('chat');
  setupDataChannel(dataChannel);

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  ws.send(JSON.stringify({ type: 'offer', sdp: offer.sdp }));
  log('[signal] offer sent');
  $('#btnCall').disabled = true;
  $('#btnHangup').disabled = false;
};

$('#btnHangup').onclick = () => { cleanup(); log('[call] hangup'); };

function createPeer() {
  pc = new RTCPeerConnection(rtcConfig);

  pc.ontrack = (ev) => { $('#remoteVideo').srcObject = ev.streams[0]; };
  pc.ondatachannel = (ev) => { dataChannel = ev.channel; setupDataChannel(dataChannel); };
  pc.onicecandidate = (ev) => { if (ev.candidate) ws.send(JSON.stringify({ type: 'candidate', candidate: ev.candidate })); };
  pc.onconnectionstatechange = () => log('[pc] state=' + pc.connectionState);
}

function setupDataChannel(dc) {
  dc.onopen = () => { log('[chat] open'); $('#chatSend').disabled = false; };
  dc.onmessage = (ev) => log('[peer] ' + ev.data);
  dc.onclose = () => { log('[chat] closed'); $('#chatSend').disabled = true; };
}

$('#chatSend').onclick = () => {
  const text = $('#chatIn').value;
  if (dataChannel && dataChannel.readyState === 'open') {
    dataChannel.send(text); log('[you] ' + text); $('#chatIn').value='';
  }
};

async function onSignal(msg) {
  if (msg.type === 'peers') { log(`[room] peers=${msg.count}`); return; }
  if (msg.type === 'ready') { ready = true; log('[signal] ready'); return; }
  if (!pc) createPeer();

  if (msg.type === 'offer') {
    await pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    ws.send(JSON.stringify({ type: 'answer', sdp: answer.sdp }));
    log('[signal] answer sent');
    $('#btnHangup').disabled = false;
  } else if (msg.type === 'answer') {
    await pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
    log('[signal] answer applied');
  } else if (msg.type === 'candidate' && msg.candidate) {
    try { await pc.addIceCandidate(msg.candidate); }
    catch (e) { log('[ice] add candidate error: ' + e.message); }
  } else if (msg.type === 'bye') {
    log('[peer] left'); cleanup();
  }
}

function cleanup() {
  try { if (dataChannel) dataChannel.close(); } catch {}
  try { if (pc) pc.close(); } catch {}
  dataChannel = null; pc = null;
  $('#chatSend').disabled = true;
  $('#btnCall').disabled = !joined;
  $('#btnHangup').disabled = true;
}
