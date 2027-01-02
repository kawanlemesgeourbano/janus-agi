import {invoke} from '@tauri-apps/api/core'
import {writable} from 'svelte/store'
import type { AnchorTemplate } from './tracker'
export type Box=[number,number,number,number]
export type VisionWindowInfo={
 hwnd:number
 title:string
 className:string
 rect:Box
 isGeosystem:boolean
 hasVincularCadastro:boolean
 innerRect?:Box|null
}
export type Setup={
 monitor:Box
 rects:Box[]
 auto:boolean
 anchors?:(AnchorTemplate|null)[]
 track?:boolean
 mode?:'geosystem'|'manual'
 targetHwnd?:number|null
 targetTitle?:string
}
export const visionRequest=writable<string>('')
export const visionBusy=writable<boolean>(false)
export const key=(city:string)=>'janus.vision.1.'+city
export function getSetup(city:string):Setup|undefined{
 try{return JSON.parse(localStorage.getItem(key(city))||'null')??undefined}catch{return undefined}
}
export async function listVisionWindows():Promise<VisionWindowInfo[]>{
 try{return await invoke<VisionWindowInfo[]>('vision_list_windows')}catch{return []}
}
export async function captureTargetWindow(hwnd?:number|null,titleHint?:string|null){
 const raw=await invoke<ArrayBuffer>('vision_capture_window',{hwnd:hwnd??null,titleHint:titleHint??null})
 const bounds=Array.from(new Int32Array(raw,0,4)) as Box
 const canvas=document.createElement('canvas')
 canvas.width=bounds[2];canvas.height=bounds[3]
 canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(raw,16),canvas.width,canvas.height),0,0)
 return {canvas,bounds}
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
