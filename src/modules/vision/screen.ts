import {invoke} from '@tauri-apps/api/core'
import {writable} from 'svelte/store'
import type { AnchorTemplate } from './tracker'
export type Box=[number,number,number,number]
export type Setup={monitor:Box,rects:Box[],auto:boolean,anchors?:(AnchorTemplate|null)[],track?:boolean}
export const visionRequest=writable<string>('')
export const visionBusy=writable<boolean>(false)
export const key=(city:string)=>'janus.vision.1.'+city
export function getSetup(city:string):Setup|undefined{
 try{return JSON.parse(localStorage.getItem(key(city))||'null')??undefined}catch{return undefined}
}
export async function capture(monitor?:Box,crop?:Box){
 const raw=await invoke<ArrayBuffer>('vision_capture',{monitor:monitor??null,crop:crop??null})
 const bounds=Array.from(new Int32Array(raw,0,4)) as Box
 const canvas=document.createElement('canvas')
 canvas.width=(crop??bounds)[2];canvas.height=(crop??bounds)[3]
 canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(raw,16),canvas.width,canvas.height),0,0)
 return {canvas,bounds}
}
export function clip(source:HTMLCanvasElement,[x,y,w,h]:Box){
 const canvas=document.createElement('canvas')
 canvas.width=w;canvas.height=h
 canvas.getContext('2d')!.drawImage(source,-x,-y)
 return canvas
}
