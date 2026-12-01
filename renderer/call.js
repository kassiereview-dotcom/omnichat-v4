/**
 * OmniChat WebRTC Audio/Video Call & Screen Sharing Manager
 */
(function (global) {
  class CallManager {
    constructor({ getIceServers, sendSignal, onCallStateChange }) {
      this.getIceServers = getIceServers;
      this.sendSignal = sendSignal;
      this.onCallStateChange = onCallStateChange;

      this.pc = null;
      this.localStream = null;
      this.remoteStream = null;
      this.currentPeerId = null;
      this.currentPeerName = '';
      this.pendingOffer = null;
      this.isVideo = true;
      this.micEnabled = true;
      this.camEnabled = true;
      this.timerInterval = null;
      this.callSeconds = 0;

      this.localVideoEl = document.getElementById('localVideo');
      this.remoteVideoEl = document.getElementById('remoteVideo');
    }

    async startCall(targetUserId, targetName, withVideo = true) {
      this.currentPeerId = targetUserId;
      this.currentPeerName = targetName;
      this.isVideo = withVideo;

      try {
        this.localStream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: withVideo,
        });
      } catch (err) {
        alert('Không thể truy cập Micro/Camera: ' + err.message);
        return;
      }

      this._setupPeerConnection(targetUserId);
      this.localStream.getTracks().forEach((track) => this.pc.addTrack(track, this.localStream));
      this.localVideoEl.srcObject = this.localStream;

      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);

      this.sendSignal({
        type: 'call-invite',
        targetUserId,
        withVideo,
        offer,
      });

      this.onCallStateChange({
        status: 'calling',
        peerName: targetName,
        withVideo,
      });
    }

    handleIncomingInvite(msg) {
      if (this.pc) {
        this.sendSignal({ type: 'call-reject', targetUserId: msg.fromUserId, reason: 'busy' });
        return;
      }
      this.pendingOffer = msg;
      this.onCallStateChange({
        status: 'incoming',
        peerId: msg.fromUserId,
        peerName: msg.fromName || msg.fromUserId,
        withVideo: !!msg.withVideo,
      });
    }

    async acceptIncomingCall() {
      if (!this.pendingOffer) return;
      const { fromUserId, fromName, withVideo, offer } = this.pendingOffer;
      this.pendingOffer = null;
      this.currentPeerId = fromUserId;
      this.currentPeerName = fromName || fromUserId;
      this.isVideo = !!withVideo;

      try {
        this.localStream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: this.isVideo,
        });
      } catch (err) {
        alert('Không thể mở Micro/Camera: ' + err.message);
        this.rejectIncomingCall();
        return;
      }

      this._setupPeerConnection(fromUserId);
      this.localStream.getTracks().forEach((track) => this.pc.addTrack(track, this.localStream));
      this.localVideoEl.srcObject = this.localStream;

      await this.pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);

      this.sendSignal({
        type: 'call-accept',
        targetUserId: fromUserId,
        answer,
      });

      this._startTimer();
      this.onCallStateChange({
        status: 'active',
        peerName: this.currentPeerName,
        withVideo: this.isVideo,
      });
    }

    rejectIncomingCall() {
      if (!this.pendingOffer) return;
      this.sendSignal({ type: 'call-reject', targetUserId: this.pendingOffer.fromUserId });
      this.pendingOffer = null;
      this.onCallStateChange({ status: 'idle' });
    }

    async handleCallAccept(msg) {
      if (!this.pc) return;
      await this.pc.setRemoteDescription(new RTCSessionDescription(msg.answer));
      this._startTimer();
      this.onCallStateChange({
        status: 'active',
        peerName: this.currentPeerName,
        withVideo: this.isVideo,
      });
    }

    async handleIceCandidate(msg) {
      if (this.pc && msg.candidate) {
        await this.pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
      }
    }

    toggleMic() {
      if (!this.localStream) return true;
      this.micEnabled = !this.micEnabled;
      this.localStream.getAudioTracks().forEach((t) => (t.enabled = this.micEnabled));
      return this.micEnabled;
    }

    toggleCam() {
      if (!this.localStream) return true;
      this.camEnabled = !this.camEnabled;
      this.localStream.getVideoTracks().forEach((t) => (t.enabled = this.camEnabled));
      return this.camEnabled;
    }

    async shareScreen() {
      if (!this.pc) return;
      try {
        const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        const screenTrack = screenStream.getVideoTracks()[0];
        const sender = this.pc.getSenders().find((s) => s.track && s.track.kind === 'video');
        if (sender) {
          await sender.replaceTrack(screenTrack);
        } else {
          this.pc.addTrack(screenTrack, screenStream);
        }
        screenTrack.onended = async () => {
          const camTrack = this.localStream && this.localStream.getVideoTracks()[0];
          if (sender && camTrack) await sender.replaceTrack(camTrack);
        };
      } catch (err) {
        console.warn('Screen share cancelled/failed:', err.message);
      }
    }

    endCall(notifyPeer = true) {
      if (notifyPeer && this.currentPeerId) {
        this.sendSignal({ type: 'call-end', targetUserId: this.currentPeerId });
      }
      if (this.timerInterval) {
        clearInterval(this.timerInterval);
        this.timerInterval = null;
      }
      if (this.pc) {
        this.pc.close();
        this.pc = null;
      }
      if (this.localStream) {
        this.localStream.getTracks().forEach((t) => t.stop());
        this.localStream = null;
      }
      this.remoteStream = null;
      this.localVideoEl.srcObject = null;
      this.remoteVideoEl.srcObject = null;
      this.currentPeerId = null;
      this.pendingOffer = null;
      this.onCallStateChange({ status: 'idle' });
    }

    _setupPeerConnection(targetUserId) {
      this.pc = new RTCPeerConnection({ iceServers: this.getIceServers() });
      this.remoteStream = new MediaStream();
      this.remoteVideoEl.srcObject = this.remoteStream;

      this.pc.ontrack = (event) => {
        event.streams[0].getTracks().forEach((track) => this.remoteStream.addTrack(track));
      };

      this.pc.onicecandidate = (e) => {
        if (e.candidate) {
          this.sendSignal({
            type: 'signal',
            channel: 'call',
            targetUserId,
            candidate: e.candidate,
          });
        }
      };

      this.pc.onconnectionstatechange = () => {
        if (this.pc && ['disconnected', 'failed', 'closed'].includes(this.pc.connectionState)) {
          this.endCall(false);
        }
      };
    }

    _startTimer() {
      this.callSeconds = 0;
      const timerEl = document.getElementById('callTimer');
      if (this.timerInterval) clearInterval(this.timerInterval);
      this.timerInterval = setInterval(() => {
        this.callSeconds++;
        const m = String(Math.floor(this.callSeconds / 60)).padStart(2, '0');
        const s = String(this.callSeconds % 60).padStart(2, '0');
        if (timerEl) timerEl.textContent = `${m}:${s}`;
      }, 1000);
    }
  }

  global.OmniCall = { CallManager };
})(window);
