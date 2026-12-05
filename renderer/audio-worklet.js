class Microphone24k extends AudioWorkletProcessor{
 constructor(){super();this.accumulator=[];this.phase=0;this.source=[];this.ratio=sampleRate/24000;}
 process(inputs){const input=inputs[0]?.[0];if(!input)return true;for(const sample of input)this.source.push(sample);while(this.phase+1<this.source.length){const i=Math.floor(this.phase),fraction=this.phase-i;this.accumulator.push(this.source[i]*(1-fraction)+this.source[i+1]*fraction);this.phase+=this.ratio;}const used=Math.floor(this.phase);this.source=this.source.slice(used);this.phase-=used;if(this.accumulator.length>=960){const values=this.accumulator.splice(0,960),buffer=new ArrayBuffer(values.length*2),view=new DataView(buffer);for(let i=0;i<values.length;i++){const value=Math.max(-1,Math.min(1,values[i]));view.setInt16(i*2,value<0?Math.round(value*32768):Math.round(value*32767),true);}this.port.postMessage(buffer,[buffer]);}return true;}
}
registerProcessor('microphone-24k',Microphone24k);
