/**
 * Shown on a profile whose account declares itself an Atmosphere group (an
 * `org.atgrp.declaration` record in its public repo). Only for viewers whose
 * server can hold spaces, the same rule as the rest of Groups.
 */
import React, { useEffect, useState } from 'react';
import { useNavigation } from '@react-navigation/native';
import { isDeclaredAtgroup, useSpacesSupport } from '../lib/atgroups';
import { AtgroupButton, AtgroupCard, AtgroupHeading, AtgroupNote } from './AtgroupParts';

export function AtgroupDeclarationBanner({ did }: { did: string | undefined }) {
  const navigation = useNavigation<any>();
  const support = useSpacesSupport();
  const [declared, setDeclared] = useState(false);

  useEffect(() => {
    setDeclared(false);
    if (!did || support !== 'supported') return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    isDeclaredAtgroup(did, controller.signal)
      .then((yes) => !controller.signal.aborted && setDeclared(yes))
      .catch(() => {})
      .finally(() => clearTimeout(timer));
    return () => controller.abort();
  }, [did, support]);

  if (!declared || !did) return null;
  return (
    <AtgroupCard>
      <AtgroupHeading>This account is a group</AtgroupHeading>
      <AtgroupNote>It's an Atmosphere group: members, roles and a private space of its own.</AtgroupNote>
      <AtgroupButton label="Open group" onPress={() => navigation.navigate('Atgroup', { did })} />
    </AtgroupCard>
  );
}
