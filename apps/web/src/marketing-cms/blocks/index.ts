import { PageHero } from './PageHero';
import { LandingHero } from './LandingHero';
import { RichTextBlock } from './RichText';
import { Faq } from './Faq';
import { CenteredCta } from './CenteredCta';
import { AtlasCarousel } from './AtlasCarousel';
import { SpineSection } from './SpineSection';
import { HowItWorks } from './HowItWorks';
import { JoinWaitlist } from './JoinWaitlist';
import { PricingPlans } from './PricingPlans';
import { GuideRail } from './GuideRail';
import { VoiceRail } from './VoiceRail';
import { FeatureCatalogue } from './FeatureCatalogue';
import { FeatureBoard } from './FeatureBoard';
import { ToolCards } from './ToolCards';
import { FreeToolEmbed } from './FreeToolEmbed';
import { StoryCarousel } from './StoryCarousel';
import { StoryOffers } from './StoryOffers';
import { StorySteps } from './StorySteps';
import { StoryRelated } from './StoryRelated';
import { TextSection } from './TextSection';

/** Phase 2 block library — Approach A: move this registry into apps/web later. */
export const marketingBlocks = [
  LandingHero,
  PageHero,
  AtlasCarousel,
  SpineSection,
  HowItWorks,
  JoinWaitlist,
  PricingPlans,
  Faq,
  GuideRail,
  VoiceRail,
  FeatureCatalogue,
  FeatureBoard,
  ToolCards,
  FreeToolEmbed,
  StoryCarousel,
  StoryOffers,
  StorySteps,
  StoryRelated,
  TextSection,
  RichTextBlock,
  CenteredCta,
];
