"use client";

import CardBox from "@/components/shared/CardBox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { ProfileDoc } from "@/lib/adminRouting";

export default function RoutingProfiles({
  profiles,
  profileTab,
  defaultMaxTokens,
  onTabChange,
  onChange,
  onDefaultMaxTokens,
}: {
  profiles: Record<string, ProfileDoc>;
  profileTab: string;
  defaultMaxTokens: number;
  onTabChange: (name: string) => void;
  onChange: (name: string, next: ProfileDoc) => void;
  onDefaultMaxTokens: (value: number) => void;
}) {
  return (
    <div id="profiles" className="min-w-0 scroll-mt-20">
      <CardBox className="border border-border/60 !gap-3 !p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h5 className="card-title">Profiles</h5>
            <p className="mt-1 text-sm text-darklink">
              Chat, code, and concise each keep their own system prompt and sampling.
            </p>
          </div>
          <div className="w-44 shrink-0">
            <Label htmlFor="policy-tokens">Default max tokens</Label>
            <Input
              id="policy-tokens"
              className="mt-1.5"
              type="number"
              min={1}
              value={defaultMaxTokens}
              onChange={(e) => onDefaultMaxTokens(Number(e.target.value))}
            />
            <p className="mt-1 text-xs text-darklink">Used when a profile omits a cap.</p>
          </div>
        </div>
        <Tabs value={profileTab} onValueChange={onTabChange}>
          <TabsList className="mb-3 h-auto flex-wrap justify-start rounded-xl bg-muted/40 p-1">
            {Object.keys(profiles).map((name) => (
              <TabsTrigger key={name} value={name} className="capitalize rounded-lg">
                {name}
              </TabsTrigger>
            ))}
          </TabsList>
          {Object.entries(profiles).map(([name, profile]) => (
            <TabsContent key={name} value={name} className="mt-0">
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_180px]">
                <div>
                  <Label htmlFor={`${name}-prompt`}>System prompt</Label>
                  <Textarea
                    id={`${name}-prompt`}
                    className="mt-2 min-h-[120px] rounded-xl"
                    value={profile.system_prompt || ""}
                    onChange={(e) =>
                      onChange(name, { ...profile, system_prompt: e.target.value })
                    }
                  />
                </div>
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
                  <div>
                    <Label htmlFor={`${name}-temp`}>Temperature</Label>
                    <Input
                      id={`${name}-temp`}
                      className="mt-2"
                      type="number"
                      step="0.1"
                      min={0}
                      max={2}
                      value={profile.temperature ?? 0.4}
                      onChange={(e) =>
                        onChange(name, { ...profile, temperature: Number(e.target.value) })
                      }
                    />
                  </div>
                  <div>
                    <Label htmlFor={`${name}-tokens`}>Max tokens</Label>
                    <Input
                      id={`${name}-tokens`}
                      className="mt-2"
                      type="number"
                      min={1}
                      value={profile.max_completion_tokens ?? 128}
                      onChange={(e) =>
                        onChange(name, {
                          ...profile,
                          max_completion_tokens: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            </TabsContent>
          ))}
        </Tabs>
      </CardBox>
    </div>
  );
}
