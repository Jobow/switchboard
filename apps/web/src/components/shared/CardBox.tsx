"use client";

import { Card } from "@/components/ui/card";

interface CardBoxProps {
  children: React.ReactNode;
  className?: string;
}

export default function CardBox({ children, className }: CardBoxProps) {
  return <Card className={`card bg-background ${className ?? ""}`}>{children}</Card>;
}
