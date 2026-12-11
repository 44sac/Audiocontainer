import { createConnection } from 'node:net';

// The Linux background service owns the serial port. Its documented wire command is an index followed by LF.
export function monkeyboardTuner(port, acknowledgement) {
  const ack = acknowledgement ? new RegExp(acknowledgement) : null;
  return index => new Promise((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    const deadline = setTimeout(() => finish(new Error('Sendersteuerung hat nicht fristgerecht geantwortet.')), 3000);
    let response = '';
    let finished = false;
    function finish(error, verified = false) {
      if (finished) return;
      finished = true;
      clearTimeout(deadline);
      if (error) {
        socket.destroy();
        reject(error);
      } else {
        socket.end();
        socket.unref();
        resolve(verified);
      }
    }
    socket.setEncoding('utf8');
    socket.once('error', error => finish(error));
    socket.once('connect', () => {
      socket.write(String(index) + '\n', error => {
        if (error) finish(error);
        else if (!ack) finish(null);
      });
    });
    socket.on('data', chunk => {
      response += chunk;
      if (response.length > 4096) finish(new Error('Antwort der Sendersteuerung ist zu groß.'));
      else if (ack?.test(response)) finish(null, true);
    });
    socket.once('close', () => finish(new Error('Sendersteuerung hat die Verbindung ohne Bestätigung geschlossen.')));
  });
}
