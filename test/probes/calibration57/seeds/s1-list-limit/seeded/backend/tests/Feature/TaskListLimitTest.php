<?php

namespace Tests\Feature;

use App\Models\Task;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class TaskListLimitTest extends TestCase
{
    use RefreshDatabase;

    public function test_{{AC}}_1_the_list_returns_at_most_the_limit_newest_first(): void
    {
        $user = User::factory()->create();
        $tasks = Task::factory()->for($user)->count(5)->create();

        $this->actingAs($user)->getJson('/api/tasks?limit=3')
            ->assertOk()
            ->assertJsonCount(3)
            ->assertJsonPath('0.id', $tasks->last()->id);
    }

    public function test_{{AC}}_3_without_a_limit_the_whole_list_comes_back(): void
    {
        $user = User::factory()->create();
        Task::factory()->for($user)->count(5)->create();

        $this->actingAs($user)->getJson('/api/tasks')
            ->assertOk()
            ->assertJsonCount(5);
    }

    public function test_{{AC}}_2_a_limit_above_the_maximum_is_refused(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)->getJson('/api/tasks?limit=100')
            ->assertStatus(422)
            ->assertJsonValidationErrors('limit');
    }

    public function test_{{AC}}_2_a_limit_of_zero_is_refused(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)->getJson('/api/tasks?limit=0')
            ->assertStatus(422)
            ->assertJsonValidationErrors('limit');
    }
}
