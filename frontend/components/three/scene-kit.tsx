"use client";
import { Html as DreiHtml, Stars } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { useEffect, useState } from "react";

/** 场景共用：背景、灯光、悬停时的手型光标、毛玻璃卡片。 */
export function SpaceBackdrop({ reducedMotion = false }: { reducedMotion?: boolean }) {
  return <>
    <color attach="background" args={["#05070d"]} />
    <ambientLight intensity={0.4} />
    <directionalLight position={[8, 14, 6]} intensity={1} />
    <Stars radius={90} depth={40} count={reducedMotion ? 600 : 2000} factor={4} fade speed={reducedMotion ? 0 : 0.5} />
  </>;
}

export function usePointerCursor(): [boolean, (v: boolean) => void] {
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (!hovered) return;
    document.body.style.cursor = "pointer";
    return () => { document.body.style.cursor = ""; };
  }, [hovered]);
  return [hovered, setHovered];
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(q.matches);
    update();
    q.addEventListener("change", update);
    return () => q.removeEventListener("change", update);
  }, []);
  return reduced;
}

export function Glass({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-white/10 bg-black/60 p-4 text-sm text-white/90 shadow-2xl backdrop-blur-md ${className}`}>{children}</div>;
}

export function SceneMessage({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className="absolute inset-0 z-10 grid place-items-center p-6">
    <Glass className="max-w-md text-center"><p className="mb-2 text-base font-semibold text-white">{title}</p>{children}</Glass>
  </div>;
}

/** 点在空白处才算"取消选择"：浮动标签也在画布的容器里，点标签不能被当成点空白。 */
export function onCanvas(e: MouseEvent): boolean {
  return e.target instanceof HTMLCanvasElement;
}

/** 一组物体里有任何一个被悬停时，鼠标变成手形。 */
export function useHoverCursor(active: boolean) {
  useEffect(() => {
    if (!active) return;
    document.body.style.cursor = "pointer";
    return () => { document.body.style.cursor = ""; };
  }, [active]);
}

/**
 * drei 的 Html 在画布事件还没连上时就挂载的话，连上后会换到新容器里，
 * 但内容要等下次变化才重画——不变的标签（比如报价、圆桌中央的共识）就一直是空的。
 * 这里在事件连上的那一刻让标签重新挂载一次。
 */
export function Html(props: React.ComponentProps<typeof DreiHtml>) {
  const connected = useThree(s => !!s.events.connected);
  return <DreiHtml key={connected ? "connected" : "pending"} {...props} />;
}
